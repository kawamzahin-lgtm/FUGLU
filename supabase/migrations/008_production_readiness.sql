-- ============================================================================
-- FUGLU COLLECTION — Production Readiness Migration (008)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 007.
-- Adds:
--   1. Payment gateway, invoice & CAPI deduplication columns on public.orders
--   2. Expanded payment_verification_status states ('awaiting_gateway', 'failed', 'refunded')
--   3. Automatic order -> order_tracking status sync trigger
--   4. Updated 16-arg place_order_atomic RPC supporting awaiting_gateway & invoice_number
--   5. payment_transactions, email_logs, and media_assets tables with strict RLS
--   6. Additional query performance & integrity constraints
-- ============================================================================

-- 1. Orders gateway, invoice, and Meta CAPI deduplication columns
alter table public.orders
  add column if not exists invoice_number text,
  add column if not exists payment_gateway text,
  add column if not exists payment_tx_id text,
  add column if not exists paid_at timestamptz,
  add column if not exists capi_purchase_sent_at timestamptz;

update public.orders
set invoice_number = 'INV-' || order_number
where invoice_number is null;

create unique index if not exists idx_orders_invoice_number
  on public.orders(invoice_number)
  where invoice_number is not null;

create index if not exists idx_orders_phone
  on public.orders(customer_phone);

create index if not exists idx_orders_payment_status
  on public.orders(payment_verification_status, created_at desc);

-- 2. Expand orders.payment_verification_status CHECK constraint cleanly
do $$
declare
  v_con_name text;
begin
  for v_con_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'orders'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%payment_verification_status%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_con_name);
  end loop;

  alter table public.orders
    add constraint orders_payment_verification_status_check
    check (
      payment_verification_status in (
        'pending_cod',
        'manual_unverified',
        'gateway_not_integrated',
        'awaiting_gateway',
        'verified',
        'failed',
        'refunded'
      )
    );
end $$;

-- 3. Automatic order -> order_tracking synchronization trigger
create or replace function public.sync_order_tracking_from_orders()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.order_tracking
  set status = new.status,
      payment_method = new.payment_method,
      payment_verification_status = new.payment_verification_status,
      subtotal_bdt = new.subtotal_bdt,
      discount_bdt = coalesce(new.discount_bdt, 0),
      delivery_fee_bdt = new.delivery_fee_bdt,
      total_bdt = new.total_bdt,
      updated_at = coalesce(new.updated_at, now())
  where order_number = new.order_number;

  return new;
end;
$$;

revoke all on function public.sync_order_tracking_from_orders() from public, anon, authenticated;

drop trigger if exists trg_sync_order_tracking_on_orders_update on public.orders;
create trigger trg_sync_order_tracking_on_orders_update
  after update of status, payment_method, payment_verification_status, subtotal_bdt, discount_bdt, delivery_fee_bdt, total_bdt
  on public.orders
  for each row
  execute function public.sync_order_tracking_from_orders();

-- 4. Update authoritative 16-parameter place_order_atomic RPC
--    Allows 'awaiting_gateway' for online SSLCommerz checkouts & populates invoice_number.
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
  v_line record;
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
  v_is_cosmetics boolean := false;
  v_var_color text;
  v_var_color_bn text;
  v_var_color_hex text;
  v_var_size text;
  v_matched_color_opt jsonb;
  v_matched_legacy_color text;
  v_resolved_color text;
  v_resolved_color_bn text;
  v_resolved_color_hex text;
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
  v_invoice_number text;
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
  if v_verif_status not in (
    'pending_cod',
    'manual_unverified',
    'gateway_not_integrated',
    'awaiting_gateway',
    'verified',
    'failed',
    'refunded'
  ) then
    raise exception 'Invalid payment verification status.';
  end if;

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
        'invoiceNumber', coalesce(v_existing_order.invoice_number, 'INV-' || v_existing_order.order_number),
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

  for v_grp in
    select
      trim(elem ->> 'productId') as product_id,
      trim(elem ->> 'variantId') as variant_id,
      sum(greatest(1, least(20, coalesce((elem ->> 'quantity')::integer, 1))))::integer as qty
    from jsonb_array_elements(p_items) as elem
    group by trim(elem ->> 'productId'), trim(elem ->> 'variantId')
    order by trim(elem ->> 'productId') asc, trim(elem ->> 'variantId') asc
  loop
    if v_grp.product_id is null or v_grp.product_id = '' or v_grp.variant_id is null or v_grp.variant_id = '' then
      raise exception 'Each bag item requires a valid productId and variantId.';
    end if;

    select * into v_prod
    from public.products
    where id = v_grp.product_id
    for update;

    if not found or v_prod.is_active is false then
      raise exception 'Product % is unavailable or inactive.', coalesce(v_grp.product_id, 'unknown');
    end if;

    select elem into v_variant
    from jsonb_array_elements(coalesce(v_prod.variants, '[]'::jsonb)) as elem
    where (elem ->> 'id') = v_grp.variant_id
    limit 1;

    if v_variant is null then
      raise exception 'Invalid variation % selected for %.', v_grp.variant_id, v_prod.title_en;
    end if;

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
  end loop;

  for v_line in
    select
      trim(elem ->> 'productId') as product_id,
      trim(elem ->> 'variantId') as variant_id,
      nullif(trim(coalesce(elem ->> 'color', '')), '') as req_color,
      sum(greatest(1, least(20, coalesce((elem ->> 'quantity')::integer, 1))))::integer as qty,
      max(nullif(trim(coalesce(elem ->> 'promoPageId', '')), '')) as promo_page_id
    from jsonb_array_elements(p_items) as elem
    group by
      trim(elem ->> 'productId'),
      trim(elem ->> 'variantId'),
      lower(coalesce(nullif(trim(coalesce(elem ->> 'color', '')), ''), '')),
      nullif(trim(coalesce(elem ->> 'color', '')), '')
    order by trim(elem ->> 'productId') asc, trim(elem ->> 'variantId') asc
  loop
    select * into v_prod
    from public.products
    where id = v_line.product_id;

    select elem into v_variant
    from jsonb_array_elements(coalesce(v_prod.variants, '[]'::jsonb)) as elem
    where (elem ->> 'id') = v_line.variant_id
    limit 1;

    select (
      v_prod.category_id = 'cat-cosmetics'
      or v_prod.category_id like 'cat-cos%'
      or exists (
        select 1
        from public.categories c
        where c.id = v_prod.category_id
          and c.parent_id = 'cat-cosmetics'
      )
    ) into v_is_cosmetics;

    v_var_color := nullif(trim(coalesce(v_variant ->> 'color', '')), '');
    v_var_color_bn := nullif(trim(coalesce(v_variant ->> 'colorBn', '')), '');
    v_var_color_hex := nullif(trim(coalesce(v_variant ->> 'colorHex', '')), '');
    v_var_size := nullif(trim(coalesce(v_variant ->> 'size', '')), '');

    v_resolved_color := null;
    v_resolved_color_bn := null;
    v_resolved_color_hex := null;

    if v_is_cosmetics then
      if v_line.req_color is not null then
        raise exception 'Color selection is not supported for cosmetics products.';
      end if;
    else
      if v_var_color is not null then
        if v_line.req_color is not null and lower(v_line.req_color) <> lower(v_var_color) then
          raise exception 'Selected color "%" does not match variation "%".', v_line.req_color, v_var_color;
        end if;
        v_resolved_color := v_var_color;
        v_resolved_color_bn := v_var_color_bn;
        v_resolved_color_hex := v_var_color_hex;
      elsif v_line.req_color is not null then
        select opt into v_matched_color_opt
        from jsonb_array_elements(coalesce(v_prod.color_options, '[]'::jsonb)) as opt
        where lower(trim(coalesce(opt ->> 'name', ''))) = lower(v_line.req_color)
        limit 1;

        if v_matched_color_opt is not null then
          v_resolved_color := trim(v_matched_color_opt ->> 'name');
          v_resolved_color_bn := nullif(trim(coalesce(v_matched_color_opt ->> 'nameBn', '')), '');
          v_resolved_color_hex := nullif(trim(coalesce(v_matched_color_opt ->> 'hex', '')), '');
        else
          select col into v_matched_legacy_color
          from unnest(coalesce(v_prod.colors, '{}'::text[])) as col
          where lower(trim(col)) = lower(v_line.req_color)
          limit 1;

          if v_matched_legacy_color is null then
            raise exception 'Invalid color "%" selected for "%".', v_line.req_color, v_prod.title_en;
          end if;
          v_resolved_color := trim(v_matched_legacy_color);
        end if;
      end if;

      if v_resolved_color is not null and (v_resolved_color_bn is null or v_resolved_color_hex is null) then
        select opt into v_matched_color_opt
        from jsonb_array_elements(coalesce(v_prod.color_options, '[]'::jsonb)) as opt
        where lower(trim(coalesce(opt ->> 'name', ''))) = lower(v_resolved_color)
        limit 1;

        if v_matched_color_opt is not null then
          v_resolved_color_bn := coalesce(v_resolved_color_bn, nullif(trim(coalesce(v_matched_color_opt ->> 'nameBn', '')), ''));
          v_resolved_color_hex := coalesce(v_resolved_color_hex, nullif(trim(coalesce(v_matched_color_opt ->> 'hex', '')), ''));
        end if;
      end if;
    end if;

    v_base_price := v_prod.price_bdt;
    if v_line.promo_page_id is not null then
      select offer_price_bdt into v_promo_page_price
      from public.promo_pages
      where id = v_line.promo_page_id
        and product_id = v_line.product_id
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

    v_subtotal_bdt := v_subtotal_bdt + (v_unit_price * v_line.qty);
    v_item_count := v_item_count + v_line.qty;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_strip_nulls(
        jsonb_build_object(
          'productId', v_prod.id,
          'variantId', v_line.variant_id,
          'titleBn', v_prod.title_bn,
          'titleEn', v_prod.title_en,
          'variantLabel', coalesce(v_variant ->> 'labelEn', 'Standard'),
          'color', v_resolved_color,
          'colorBn', v_resolved_color_bn,
          'colorHex', v_resolved_color_hex,
          'size', v_var_size,
          'sku', coalesce(v_variant ->> 'sku', v_prod.sku),
          'unitPriceBDT', v_unit_price,
          'quantity', v_line.qty
        )
      )
    );
  end loop;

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
  v_invoice_number := 'INV-' || p_order_number;

  insert into public.orders (
    id, order_number, invoice_number, customer_uid, customer_name, customer_phone, customer_email,
    address, city, shipping_zone, items, subtotal_bdt, discount_bdt, promo_code,
    delivery_fee_bdt, total_bdt, payment_method, payment_reference,
    payment_verification_status, status, notes, idempotency_key, created_at, updated_at
  ) values (
    p_order_id, p_order_number, v_invoice_number, p_customer_uid, p_customer_name, p_customer_phone, p_customer_email,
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
    'invoiceNumber', v_invoice_number,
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

revoke all on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) to service_role;

-- 5. Payment Gateway Transactions Table (SSLCommerz / future gateways)
create table if not exists public.payment_transactions (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  order_number text not null,
  gateway text not null default 'sslcommerz',
  tran_id text not null unique,
  val_id text,
  bank_tran_id text,
  amount_bdt numeric(12, 2) not null check (amount_bdt >= 0),
  currency text not null default 'BDT',
  status text not null default 'initiated'
    check (status in ('initiated', 'validated', 'failed', 'cancelled', 'amount_mismatch', 'currency_mismatch')),
  session_key text,
  gateway_response_json jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_tx_order_number
  on public.payment_transactions(order_number, created_at desc);

alter table public.payment_transactions enable row level security;

drop policy if exists "payment_transactions_admin_read" on public.payment_transactions;
create policy "payment_transactions_admin_read" on public.payment_transactions
  for select
  using (public.is_fuglu_admin());

-- 6. Transactional Email Delivery Logs
create table if not exists public.email_logs (
  id text primary key,
  order_number text,
  template text not null,
  recipient text not null,
  provider text not null default 'unconfigured',
  status text not null check (status in ('sent', 'failed', 'not_configured')),
  provider_message_id text,
  attempts integer not null default 1 check (attempts >= 1),
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_logs_order_created
  on public.email_logs(order_number, created_at desc);

alter table public.email_logs enable row level security;

drop policy if exists "email_logs_admin_read" on public.email_logs;
create policy "email_logs_admin_read" on public.email_logs
  for select
  using (public.is_fuglu_admin());

-- 7. Media Assets Registry (server-verified image uploads)
create table if not exists public.media_assets (
  id text primary key,
  folder text not null,
  object_path text not null unique,
  public_url text not null,
  mime_type text not null,
  byte_size integer not null check (byte_size > 0),
  width integer,
  height integer,
  alt_text text not null default '',
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_media_assets_folder_created
  on public.media_assets(folder, created_at desc);

alter table public.media_assets enable row level security;

drop policy if exists "media_assets_admin_read" on public.media_assets;
create policy "media_assets_admin_read" on public.media_assets
  for select
  using (public.is_fuglu_admin());

-- 8. Products variants integrity constraint
do $$
begin
  alter table public.products
    add constraint products_variants_is_array
    check (jsonb_typeof(variants) = 'array') not valid;
exception
  when duplicate_object then null;
end $$;

alter table public.products
  validate constraint products_variants_is_array;
