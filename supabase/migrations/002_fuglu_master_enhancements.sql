-- ============================================================================
-- FUGLU COLLECTION — Additive Master Enhancements Migration (002)
-- Safe & Idempotent: Run manually in Supabase SQL Editor when ready to deploy.
-- Does NOT drop or reset any existing tables or records.
-- ============================================================================

-- 1. Nested Subcategory Support on public.categories
alter table public.categories
  add column if not exists parent_id text references public.categories(id) on delete set null;

alter table public.categories
  add column if not exists level integer not null default 0;

create index if not exists idx_categories_parent on public.categories(parent_id, sort_order);

-- 2. Subcategory, Shoe Size & Color Metadata on public.products
alter table public.products
  add column if not exists subcategory_id text references public.categories(id) on delete set null;

alter table public.products
  add column if not exists sizes text[] not null default '{}';

alter table public.products
  add column if not exists colors text[] not null default '{}';

create index if not exists idx_products_subcategory on public.products(subcategory_id);

-- 3. Promo Discount Metadata on Orders & Public Tracking
alter table public.orders
  add column if not exists promo_code text;

alter table public.orders
  add column if not exists discount_bdt numeric(12, 2) not null default 0;

alter table public.order_tracking
  add column if not exists promo_code text;

alter table public.order_tracking
  add column if not exists discount_bdt numeric(12, 2) not null default 0;

-- 4. Server-Validated Promo Codes Table
create table if not exists public.promo_codes (
  id text primary key,
  code text not null unique,
  description_bn text not null default '',
  description_en text not null default '',
  discount_percent integer not null check (discount_percent between 1 and 90),
  min_order_bdt numeric(12, 2) not null default 0 check (min_order_bdt >= 0),
  max_discount_bdt numeric(12, 2),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days'),
  usage_limit integer,
  used_count integer not null default 0 check (used_count >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_promo_codes_code_active on public.promo_codes(code, is_active);

alter table public.promo_codes enable row level security;

drop policy if exists "promo_codes_public_read" on public.promo_codes;
create policy "promo_codes_public_read" on public.promo_codes for select
  using (is_active = true or public.is_fuglu_admin());

drop policy if exists "promo_codes_admin_write" on public.promo_codes;
create policy "promo_codes_admin_write" on public.promo_codes for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- 5. Persistent Customer Wishlists Table
create table if not exists public.wishlists (
  customer_uid uuid primary key references auth.users(id) on delete cascade,
  product_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.wishlists enable row level security;

drop policy if exists "wishlists_owner_read" on public.wishlists;
create policy "wishlists_owner_read" on public.wishlists for select
  using (auth.uid() = customer_uid or public.is_fuglu_admin());

drop policy if exists "wishlists_owner_insert" on public.wishlists;
create policy "wishlists_owner_insert" on public.wishlists for insert
  with check (auth.uid() = customer_uid or public.is_fuglu_admin());

drop policy if exists "wishlists_owner_update" on public.wishlists;
create policy "wishlists_owner_update" on public.wishlists for update
  using (auth.uid() = customer_uid or public.is_fuglu_admin())
  with check (auth.uid() = customer_uid or public.is_fuglu_admin());

drop policy if exists "wishlists_owner_delete" on public.wishlists;
create policy "wishlists_owner_delete" on public.wishlists for delete
  using (auth.uid() = customer_uid or public.is_fuglu_admin());

-- 6. First-Party Storefront Analytics Events Table (No PII)
create table if not exists public.site_analytics_events (
  id text primary key,
  visitor_id text not null,
  session_id text not null,
  event_type text not null check (event_type in ('page_view', 'session_start')),
  path text not null default '/',
  product_id text,
  order_number text,
  created_at timestamptz not null default now()
);

create index if not exists idx_analytics_created on public.site_analytics_events(created_at desc);
create index if not exists idx_analytics_session on public.site_analytics_events(session_id);

alter table public.site_analytics_events enable row level security;

drop policy if exists "analytics_public_insert" on public.site_analytics_events;
create policy "analytics_public_insert" on public.site_analytics_events for insert
  with check (event_type in ('page_view', 'session_start'));

drop policy if exists "analytics_admin_read" on public.site_analytics_events;
create policy "analytics_admin_read" on public.site_analytics_events for select
  using (public.is_fuglu_admin());

-- 7. Upgrade place_order_atomic RPC to accept optional Promo Code + Discount BDT
--    and atomically increment promo_codes.used_count inside the order transaction.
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
  p_subtotal_bdt numeric,
  p_delivery_fee_bdt numeric,
  p_total_bdt numeric,
  p_payment_method text,
  p_payment_reference text,
  p_payment_verification_status text,
  p_notes text,
  p_promo_code text default null,
  p_discount_bdt numeric default 0
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_product_id text;
  v_variant_id text;
  v_qty integer;
  v_stock_id text;
  v_current_stock integer;
  v_new_stock integer;
  v_item_count integer := 0;
  v_existing_variants jsonb;
  v_updated_variants jsonb;
  v_clean_promo text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Shopping bag must contain at least one item.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := v_item ->> 'productId';
    v_variant_id := v_item ->> 'variantId';
    v_qty := greatest(1, least(20, coalesce((v_item ->> 'quantity')::integer, 1)));
    v_item_count := v_item_count + v_qty;
    v_stock_id := v_product_id || '_' || v_variant_id;

    select stock into v_current_stock
    from public.product_stock
    where id = v_stock_id
    for update;

    if not found then
      raise exception 'Insufficient stock or missing inventory record for %.', v_stock_id;
    end if;

    if v_current_stock < v_qty then
      raise exception 'Insufficient stock for product % (available: %, requested: %).', v_product_id, v_current_stock, v_qty;
    end if;

    v_new_stock := v_current_stock - v_qty;

    update public.product_stock
    set stock = v_new_stock,
        updated_at = now()
    where id = v_stock_id;

    select variants into v_existing_variants
    from public.products
    where id = v_product_id
    for update;

    if found and jsonb_typeof(v_existing_variants) = 'array' then
      select jsonb_agg(
        case
          when (elem ->> 'id') = v_variant_id
            then jsonb_set(elem, '{stock}', to_jsonb(v_new_stock), true)
          else elem
        end
      )
      into v_updated_variants
      from jsonb_array_elements(v_existing_variants) as elem;

      update public.products
      set variants = coalesce(v_updated_variants, v_existing_variants),
          updated_at = now()
      where id = v_product_id;
    end if;
  end loop;

  v_clean_promo := nullif(upper(trim(coalesce(p_promo_code, ''))), '');

  if v_clean_promo is not null then
    update public.promo_codes
    set used_count = used_count + 1,
        updated_at = now()
    where code = v_clean_promo
      and is_active = true
      and (usage_limit is null or used_count < usage_limit);
  end if;

  insert into public.orders (
    id, order_number, customer_uid, customer_name, customer_phone, customer_email,
    address, city, shipping_zone, items, subtotal_bdt, discount_bdt, promo_code,
    delivery_fee_bdt, total_bdt, payment_method, payment_reference,
    payment_verification_status, status, notes
  ) values (
    p_order_id, p_order_number, p_customer_uid, p_customer_name, p_customer_phone, p_customer_email,
    p_address, p_city, p_shipping_zone, p_items, p_subtotal_bdt, greatest(0, coalesce(p_discount_bdt, 0)), v_clean_promo,
    p_delivery_fee_bdt, p_total_bdt, p_payment_method, p_payment_reference,
    coalesce(p_payment_verification_status, 'pending_cod'), 'pending', p_notes
  );

  insert into public.order_tracking (
    order_number, status, payment_method, payment_verification_status,
    city, item_count, subtotal_bdt, discount_bdt, promo_code, delivery_fee_bdt, total_bdt
  ) values (
    p_order_number, 'pending', p_payment_method, coalesce(p_payment_verification_status, 'pending_cod'),
    p_city, greatest(1, v_item_count), p_subtotal_bdt, greatest(0, coalesce(p_discount_bdt, 0)), v_clean_promo,
    p_delivery_fee_bdt, p_total_bdt
  );
end;
$$;

grant execute on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, text, text, text, text, numeric
) to anon, authenticated;
