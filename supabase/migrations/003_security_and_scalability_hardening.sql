-- ============================================================================
-- FUGLU COLLECTION — Security, Checkout Authority & Scalability Migration (003)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 01 + 002.
-- Does NOT drop user data or reset existing tables.
-- ============================================================================

-- 1. Backfill initial verified admin row into public.admins (before removing email bypass)
insert into public.admins (uid, email, role)
select id, email, 'super_admin'
from auth.users
where lower(coalesce(email, '')) = 'kawam.zahin@gmail.com'
  and (email_confirmed_at is not null or confirmed_at is not null)
on conflict (uid) do nothing;

-- Remove hardcoded super-admin email bypass from runtime RBAC helper.
-- Authorization is strictly database-backed via public.admins.
create or replace function public.is_fuglu_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      where a.uid = auth.uid()
    );
$$;

grant execute on function public.is_fuglu_admin() to authenticated;
revoke execute on function public.is_fuglu_admin() from anon;

-- 2. Order idempotency support (prevents duplicate order/promo redemption on retries)
alter table public.orders
  add column if not exists idempotency_key text;

create unique index if not exists idx_orders_idempotency_key
  on public.orders(idempotency_key)
  where idempotency_key is not null;

-- 3. Performance & Scalability Indexes
create index if not exists idx_orders_created_at
  on public.orders(created_at desc);

create index if not exists idx_orders_status_created
  on public.orders(status, created_at desc);

create index if not exists idx_categories_active_sort
  on public.categories(is_active, sort_order);

create index if not exists idx_promo_pages_published
  on public.promo_pages(is_published);

create index if not exists idx_support_tickets_status_created
  on public.support_tickets(status, created_at desc);

create index if not exists idx_support_tickets_customer
  on public.support_tickets(customer_uid, created_at desc);

create index if not exists idx_analytics_type_created
  on public.site_analytics_events(event_type, created_at desc);

create index if not exists idx_analytics_visitor
  on public.site_analytics_events(visitor_id);

-- 4. Order Tracking Privacy & Public Table Spam Hardening
-- Block unrestricted public SELECT on order_tracking (must verify order_number + phone via Worker)
drop policy if exists "order_tracking_public_read" on public.order_tracking;
drop policy if exists "order_tracking_admin_read" on public.order_tracking;
create policy "order_tracking_admin_read" on public.order_tracking
  for select using (public.is_fuglu_admin());

-- Route anonymous analytics & support ticket writes through Cloudflare Worker (service_role)
drop policy if exists "analytics_public_insert" on public.site_analytics_events;
drop policy if exists "support_tickets_public_create" on public.support_tickets;
create policy "support_tickets_authenticated_create" on public.support_tickets
  for insert
  with check (
    public.is_fuglu_admin()
    or (auth.uid() is not null and auth.uid() = customer_uid and status = 'open')
  );

-- 5. Resolve place_order_atomic Overload Conflict (Drop legacy 17-arg and 19-arg signatures)
drop function if exists public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, text, text, text
);

drop function if exists public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, text, text, text, text, numeric
);

-- 6. Server-Authoritative Atomic Checkout RPC (Restricted strictly to service_role)
-- Computes product prices, variant deltas, published promo-funnel pricing,
-- promo code discount & usage limits, delivery charges, and totals inside PostgreSQL.
create or replace function public.place_order_atomic(
  p_order_id text,
  p_order_number text,
  p_customer_uid uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_address text,
  p_city text,
  p_shipping_zone text,
  p_items jsonb,
  p_payment_method text,
  p_payment_reference text,
  p_payment_verification_status text,
  p_notes text,
  p_promo_code text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_idempotency text;
  v_existing_order record;
  v_grp record;
  v_prod record;
  v_variant jsonb;
  v_base_price numeric(12, 2);
  v_promo_page_price numeric(12, 2);
  v_unit_price numeric(12, 2);
  v_current_stock integer;
  v_new_stock integer;
  v_updated_variants jsonb;
  v_verified_items jsonb := '[]'::jsonb;
  v_subtotal_bdt numeric(12, 2) := 0;
  v_item_count integer := 0;
  v_clean_promo text;
  v_promo record;
  v_discount_bdt numeric(12, 2) := 0;
  v_discounted_subtotal numeric(12, 2) := 0;
  v_cms jsonb;
  v_dhaka_fee numeric(12, 2) := 70;
  v_outside_fee numeric(12, 2) := 130;
  v_free_threshold numeric(12, 2) := 5000;
  v_delivery_fee_bdt numeric(12, 2) := 0;
  v_total_bdt numeric(12, 2) := 0;
  v_now timestamptz := now();
  v_verif_status text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Shopping bag must contain at least one item.';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'Shopping bag cannot exceed 50 line items.';
  end if;

  if p_shipping_zone not in ('dhaka', 'outside_dhaka') then
    raise exception 'Invalid shipping zone.';
  end if;

  if p_payment_method not in ('cod', 'bkash', 'nagad', 'rocket', 'card') then
    raise exception 'Invalid payment method.';
  end if;

  v_verif_status := coalesce(nullif(trim(coalesce(p_payment_verification_status, '')), ''), 'pending_cod');
  if v_verif_status not in ('pending_cod', 'manual_unverified', 'gateway_not_integrated', 'verified') then
    raise exception 'Invalid payment verification status.';
  end if;

  -- Idempotency deduplication under transaction advisory lock
  v_clean_idempotency := nullif(trim(coalesce(p_idempotency_key, '')), '');
  if v_clean_idempotency is not null then
    perform pg_advisory_xact_lock(hashtext('ord_idem_' || v_clean_idempotency));
    select * into v_existing_order
    from public.orders
    where idempotency_key = v_clean_idempotency
    limit 1;

    if found then
      return jsonb_build_object(
        'duplicate', true,
        'id', v_existing_order.id,
        'orderNumber', v_existing_order.order_number,
        'customerUid', v_existing_order.customer_uid,
        'customerName', v_existing_order.customer_name,
        'customerPhone', v_existing_order.customer_phone,
        'customerEmail', v_existing_order.customer_email,
        'address', v_existing_order.address,
        'city', v_existing_order.city,
        'shippingZone', v_existing_order.shipping_zone,
        'items', v_existing_order.items,
        'subtotalBDT', v_existing_order.subtotal_bdt,
        'discountBDT', v_existing_order.discount_bdt,
        'promoCode', v_existing_order.promo_code,
        'deliveryFeeBDT', v_existing_order.delivery_fee_bdt,
        'totalBDT', v_existing_order.total_bdt,
        'paymentMethod', v_existing_order.payment_method,
        'paymentReference', v_existing_order.payment_reference,
        'paymentVerificationStatus', v_existing_order.payment_verification_status,
        'status', v_existing_order.status,
        'notes', v_existing_order.notes,
        'createdAt', v_existing_order.created_at
      );
    end if;
  end if;

  -- Group duplicate lines and sort deterministically by (productId, variantId) to prevent deadlocks
  for v_grp in
    select
      trim(elem ->> 'productId') as product_id,
      trim(elem ->> 'variantId') as variant_id,
      sum(greatest(1, least(20, coalesce((elem ->> 'quantity')::integer, 1))))::integer as qty,
      max(nullif(trim(coalesce(elem ->> 'promoPageId', '')), '')) as promo_page_id
    from jsonb_array_elements(p_items) as elem
    group by trim(elem ->> 'productId'), trim(elem ->> 'variantId')
    order by trim(elem ->> 'productId') asc, trim(elem ->> 'variantId') asc
  loop
    if v_grp.product_id is null or v_grp.product_id = '' or v_grp.variant_id is null or v_grp.variant_id = '' then
      raise exception 'Each bag item requires a valid productId and variantId.';
    end if;

    -- Lock product row and validate active status
    select * into v_prod
    from public.products
    where id = v_grp.product_id
    for update;

    if not found or v_prod.is_active is false then
      raise exception 'Product % is unavailable or inactive.', coalesce(v_grp.product_id, 'unknown');
    end if;

    -- Validate variant exists in authoritative product variants JSONB
    select elem into v_variant
    from jsonb_array_elements(coalesce(v_prod.variants, '[]'::jsonb)) as elem
    where (elem ->> 'id') = v_grp.variant_id
    limit 1;

    if v_variant is null then
      raise exception 'Invalid variation % selected for %.', v_grp.variant_id, v_prod.title_en;
    end if;

    -- Lock stock row and verify non-negative stock
    select stock into v_current_stock
    from public.product_stock
    where id = v_grp.product_id || '_' || v_grp.variant_id
    for update;

    if not found then
      raise exception 'Missing inventory record for % (%).', v_prod.title_en, v_grp.variant_id;
    end if;

    if v_current_stock < v_grp.qty then
      raise exception 'Insufficient stock for % (available: %, requested: %).',
        v_prod.title_en, v_current_stock, v_grp.qty;
    end if;

    v_new_stock := v_current_stock - v_grp.qty;

    update public.product_stock
    set stock = v_new_stock,
        updated_at = v_now
    where id = v_grp.product_id || '_' || v_grp.variant_id;

    -- Keep embedded product variants JSON synchronized
    if jsonb_typeof(v_prod.variants) = 'array' then
      select jsonb_agg(
        case
          when (elem ->> 'id') = v_grp.variant_id
            then jsonb_set(elem, '{stock}', to_jsonb(v_new_stock), true)
          else elem
        end
      )
      into v_updated_variants
      from jsonb_array_elements(v_prod.variants) as elem;

      update public.products
      set variants = coalesce(v_updated_variants, v_prod.variants),
          updated_at = v_now
      where id = v_grp.product_id;
    end if;

    -- Determine authoritative base price (supports published promo_pages offer_price_bdt if explicitly referenced)
    v_base_price := v_prod.price_bdt;
    if v_grp.promo_page_id is not null then
      select offer_price_bdt into v_promo_page_price
      from public.promo_pages
      where id = v_grp.promo_page_id
        and product_id = v_grp.product_id
        and is_published = true
      limit 1;

      if found and v_promo_page_price is not null and v_promo_page_price > 0 then
        v_base_price := v_promo_page_price;
      end if;
    end if;

    v_unit_price := greatest(
      1,
      round(v_base_price + coalesce((v_variant ->> 'priceDeltaBDT')::numeric, 0))
    );

    v_subtotal_bdt := v_subtotal_bdt + (v_unit_price * v_grp.qty);
    v_item_count := v_item_count + v_grp.qty;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'productId', v_prod.id,
        'variantId', v_grp.variant_id,
        'titleBn', v_prod.title_bn,
        'titleEn', v_prod.title_en,
        'variantLabel', coalesce(v_variant ->> 'labelEn', 'Standard'),
        'sku', coalesce(v_variant ->> 'sku', v_prod.sku),
        'unitPriceBDT', v_unit_price,
        'quantity', v_grp.qty
      )
    );
  end loop;

  -- Authoritative Promo Code validation & atomic slot lock
  v_clean_promo := nullif(upper(trim(coalesce(p_promo_code, ''))), '');
  if v_clean_promo is not null then
    select * into v_promo
    from public.promo_codes
    where code = v_clean_promo
    for update;

    if not found then
      raise exception 'Promo code "%" is invalid.', v_clean_promo;
    end if;

    if v_promo.is_active is false then
      raise exception 'Promo code "%" is currently inactive.', v_clean_promo;
    end if;

    if v_now < v_promo.starts_at then
      raise exception 'Promo code "%" is not active yet.', v_clean_promo;
    end if;

    if v_now > v_promo.expires_at then
      raise exception 'Promo code "%" has expired.', v_clean_promo;
    end if;

    if v_promo.usage_limit is not null and v_promo.used_count >= v_promo.usage_limit then
      raise exception 'Promo code "%" has reached its redemption limit.', v_clean_promo;
    end if;

    if v_subtotal_bdt < coalesce(v_promo.min_order_bdt, 0) then
      raise exception 'Promo code "%" requires a minimum order of BDT %.',
        v_clean_promo, v_promo.min_order_bdt;
    end if;

    v_discount_bdt := round((v_subtotal_bdt * greatest(1, least(90, v_promo.discount_percent))) / 100.0);
    if v_promo.max_discount_bdt is not null and v_promo.max_discount_bdt > 0 then
      v_discount_bdt := least(v_discount_bdt, v_promo.max_discount_bdt);
    end if;
    v_discount_bdt := least(v_subtotal_bdt, greatest(0, v_discount_bdt));

    update public.promo_codes
    set used_count = used_count + 1,
        updated_at = v_now
    where id = v_promo.id
      and is_active = true
      and (usage_limit is null or used_count < usage_limit);

    if not found then
      raise exception 'Promo code "%" redemption limit reached concurrently.', v_clean_promo;
    end if;
  end if;

  -- Authoritative Delivery Fee from site_settings (public CMS)
  select value -> 'cms' into v_cms
  from public.site_settings
  where key = 'public'
  limit 1;

  if v_cms is not null then
    v_dhaka_fee := greatest(0, coalesce((v_cms ->> 'dhakaDeliveryFee')::numeric, 70));
    v_outside_fee := greatest(0, coalesce((v_cms ->> 'outsideDhakaDeliveryFee')::numeric, 130));
    v_free_threshold := greatest(0, coalesce((v_cms ->> 'freeShippingThreshold')::numeric, 5000));
  end if;

  v_discounted_subtotal := greatest(0, v_subtotal_bdt - v_discount_bdt);
  if v_free_threshold > 0 and v_discounted_subtotal >= v_free_threshold then
    v_delivery_fee_bdt := 0;
  else
    v_delivery_fee_bdt := case
      when p_shipping_zone = 'dhaka' then v_dhaka_fee
      else v_outside_fee
    end;
  end if;

  v_total_bdt := v_discounted_subtotal + v_delivery_fee_bdt;

  insert into public.orders (
    id, order_number, customer_uid, customer_name, customer_phone, customer_email,
    address, city, shipping_zone, items, subtotal_bdt, discount_bdt, promo_code,
    delivery_fee_bdt, total_bdt, payment_method, payment_reference,
    payment_verification_status, status, notes, idempotency_key, created_at, updated_at
  ) values (
    p_order_id, p_order_number, p_customer_uid, p_customer_name, p_customer_phone, p_customer_email,
    p_address, p_city, p_shipping_zone, v_verified_items, v_subtotal_bdt, v_discount_bdt, v_clean_promo,
    v_delivery_fee_bdt, v_total_bdt, p_payment_method, p_payment_reference,
    v_verif_status, 'pending', p_notes, v_clean_idempotency, v_now, v_now
  );

  insert into public.order_tracking (
    order_number, status, payment_method, payment_verification_status,
    city, item_count, subtotal_bdt, discount_bdt, promo_code, delivery_fee_bdt, total_bdt, created_at, updated_at
  ) values (
    p_order_number, 'pending', p_payment_method, v_verif_status,
    p_city, greatest(1, v_item_count), v_subtotal_bdt, v_discount_bdt, v_clean_promo,
    v_delivery_fee_bdt, v_total_bdt, v_now, v_now
  );

  return jsonb_build_object(
    'duplicate', false,
    'id', p_order_id,
    'orderNumber', p_order_number,
    'customerUid', p_customer_uid,
    'customerName', p_customer_name,
    'customerPhone', p_customer_phone,
    'customerEmail', p_customer_email,
    'address', p_address,
    'city', p_city,
    'shippingZone', p_shipping_zone,
    'items', v_verified_items,
    'subtotalBDT', v_subtotal_bdt,
    'discountBDT', v_discount_bdt,
    'promoCode', v_clean_promo,
    'deliveryFeeBDT', v_delivery_fee_bdt,
    'totalBDT', v_total_bdt,
    'paymentMethod', p_payment_method,
    'paymentReference', p_payment_reference,
    'paymentVerificationStatus', v_verif_status,
    'status', 'pending',
    'notes', p_notes,
    'createdAt', v_now
  );
end;
$$;

-- Prevent direct anonymous/authenticated execution of privileged checkout RPC
revoke all on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) to service_role;

-- 7. Database-Side Analytics & Admin Order Aggregation RPCs
create or replace function public.get_analytics_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select
      coalesce(p_from, '-infinity'::timestamptz) as dt_from,
      coalesce(p_to, 'infinity'::timestamptz) as dt_to,
      date_trunc('day', now() at time zone 'UTC') as today_start_utc
  ),
  ranged as (
    select
      count(distinct e.visitor_id)::integer as total_visitors,
      count(distinct e.session_id)::integer as total_sessions,
      count(*) filter (where e.event_type = 'page_view')::integer as total_page_views
    from public.site_analytics_events e, bounds b
    where e.created_at >= b.dt_from
      and e.created_at <= b.dt_to
  ),
  today_stats as (
    select
      count(distinct e.visitor_id)::integer as today_visitors,
      count(distinct e.session_id)::integer as today_sessions,
      count(*) filter (where e.event_type = 'page_view')::integer as today_page_views
    from public.site_analytics_events e, bounds b
    where (e.created_at at time zone 'UTC') >= b.today_start_utc
  )
  select jsonb_build_object(
    'totalVisitors', coalesce(r.total_visitors, 0),
    'totalSessions', coalesce(r.total_sessions, 0),
    'totalPageViews', coalesce(r.total_page_views, 0),
    'todayVisitors', coalesce(t.today_visitors, 0),
    'todaySessions', coalesce(t.today_sessions, 0),
    'todayPageViews', coalesce(t.today_page_views, 0)
  )
  from ranged r, today_stats t;
$$;

revoke all on function public.get_analytics_summary(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_analytics_summary(timestamptz, timestamptz)
  to service_role;

create or replace function public.get_admin_order_analytics(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select
      coalesce(p_from, date_trunc('month', now())) as dt_from,
      coalesce(p_to, now()) as dt_to,
      date_trunc('day', now()) as today_start,
      date_trunc('month', now()) as month_start
  ),
  snap as (
    select
      count(*)::integer as total_orders,
      coalesce(sum(total_bdt) filter (where status <> 'cancelled'), 0)::numeric as total_revenue,
      count(*) filter (where created_at >= b.today_start)::integer as today_orders,
      count(*) filter (where created_at >= b.today_start and status = 'pending')::integer as today_pending,
      count(*) filter (where created_at >= b.today_start and status = 'confirmed')::integer as today_confirmed,
      coalesce(sum(total_bdt) filter (where created_at >= b.today_start and status <> 'cancelled'), 0)::numeric as today_revenue,
      count(*) filter (where created_at >= b.month_start)::integer as monthly_orders,
      count(*) filter (where created_at >= b.month_start and status = 'pending')::integer as monthly_pending,
      count(*) filter (where created_at >= b.month_start and status = 'delivered')::integer as monthly_delivered,
      coalesce(sum(total_bdt) filter (where created_at >= b.month_start and status <> 'cancelled'), 0)::numeric as monthly_revenue,
      count(*) filter (where status in ('confirmed', 'shipped'))::integer as in_transit_count
    from public.orders, bounds b
  ),
  ranged_orders as (
    select o.*
    from public.orders o, bounds b
    where o.created_at >= b.dt_from
      and o.created_at <= b.dt_to
  ),
  ranged_kpis as (
    select
      count(*)::integer as range_total_orders,
      count(*) filter (where status <> 'cancelled')::integer as range_non_cancelled,
      coalesce(sum(total_bdt) filter (where status <> 'cancelled'), 0)::numeric as range_revenue,
      coalesce(sum(discount_bdt) filter (where status <> 'cancelled'), 0)::numeric as range_discounts,
      count(*) filter (where status = 'pending')::integer as st_pending,
      count(*) filter (where status = 'confirmed')::integer as st_confirmed,
      count(*) filter (where status = 'shipped')::integer as st_shipped,
      count(*) filter (where status = 'delivered')::integer as st_delivered,
      count(*) filter (where status = 'cancelled')::integer as st_cancelled
    from ranged_orders
  ),
  daily as (
    select
      to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day,
      count(*)::integer as orders,
      coalesce(sum(total_bdt), 0)::numeric as revenue
    from ranged_orders
    where status <> 'cancelled'
    group by 1
    order by 1 asc
  ),
  top_prods as (
    select
      item ->> 'productId' as "productId",
      max(item ->> 'titleBn') as "titleBn",
      max(item ->> 'titleEn') as "titleEn",
      sum(greatest(1, coalesce((item ->> 'quantity')::integer, 1)))::integer as units,
      sum(
        coalesce((item ->> 'unitPriceBDT')::numeric, 0) *
        greatest(1, coalesce((item ->> 'quantity')::integer, 1))
      )::numeric as revenue
    from ranged_orders, jsonb_array_elements(items) as item
    where status <> 'cancelled'
    group by 1
    order by units desc, revenue desc
    limit 8
  ),
  cust_counts as (
    select
      count(*)::integer as total_customers,
      count(*) filter (where c.created_at >= b.dt_from and c.created_at <= b.dt_to)::integer as new_in_range
    from public.customers c, bounds b
  )
  select jsonb_build_object(
    'totalOrders', s.total_orders,
    'totalRevenue', s.total_revenue,
    'todayOrders', s.today_orders,
    'todayPending', s.today_pending,
    'todayConfirmed', s.today_confirmed,
    'todayRevenue', s.today_revenue,
    'monthlyOrders', s.monthly_orders,
    'monthlyPending', s.monthly_pending,
    'monthlyDelivered', s.monthly_delivered,
    'monthlyRevenue', s.monthly_revenue,
    'inTransitCount', s.in_transit_count,
    'totalCustomers', cc.total_customers,
    'newCustomersInRange', cc.new_in_range,
    'rangeTotalOrders', rk.range_total_orders,
    'rangeNonCancelledOrders', rk.range_non_cancelled,
    'rangeRevenue', rk.range_revenue,
    'rangeDiscounts', rk.range_discounts,
    'statusBreakdown', jsonb_build_object(
      'pending', rk.st_pending,
      'confirmed', rk.st_confirmed,
      'shipped', rk.st_shipped,
      'delivered', rk.st_delivered,
      'cancelled', rk.st_cancelled
    ),
    'dailySeries', coalesce((select jsonb_agg(row_to_json(d)) from daily d), '[]'::jsonb),
    'topProducts', coalesce((select jsonb_agg(row_to_json(tp)) from top_prods tp), '[]'::jsonb)
  )
  from snap s, ranged_kpis rk, cust_counts cc;
$$;

revoke all on function public.get_admin_order_analytics(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_admin_order_analytics(timestamptz, timestamptz)
  to service_role;

-- 8. Trim Realtime Broadcast Storm: Keep ONLY product_stock on supabase_realtime
do $$
begin
  begin
    alter publication supabase_realtime drop table public.categories;
  exception when undefined_object or invalid_parameter_value then null;
  end;
  begin
    alter publication supabase_realtime drop table public.products;
  exception when undefined_object or invalid_parameter_value then null;
  end;
  begin
    alter publication supabase_realtime drop table public.promo_pages;
  exception when undefined_object or invalid_parameter_value then null;
  end;
  begin
    alter publication supabase_realtime drop table public.site_settings;
  exception when undefined_object or invalid_parameter_value then null;
  end;
end $$;
