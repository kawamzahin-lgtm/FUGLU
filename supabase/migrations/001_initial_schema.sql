-- ============================================================================
-- FUGLU COLLECTION — Initial Baseline Schema Migration (001)
-- Foundation for Staging & Production PostgreSQL Database
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Admins table (RBAC source of truth)
create table if not exists public.admins (
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'super_admin' check (role in ('super_admin', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Server-side helper to check verified admin permissions safely (database-backed only)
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
      select 1 from public.admins a
      where a.uid = auth.uid()
    );
$$;

grant execute on function public.is_fuglu_admin() to authenticated;

-- 2. Categories (3 core protected categories + expandable dynamic categories)
create table if not exists public.categories (
  id text primary key,
  slug text not null unique,
  name_bn text not null,
  name_en text not null,
  description_bn text not null default '',
  description_en text not null default '',
  image_url text not null default '',
  sort_order integer not null default 10,
  is_active boolean not null default true,
  is_core boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Products
create table if not exists public.products (
  id text primary key,
  category_id text not null references public.categories(id) on update cascade,
  slug text not null unique,
  title_bn text not null,
  title_en text not null,
  subtitle_bn text not null default '',
  subtitle_en text not null default '',
  description_bn text not null default '',
  description_en text not null default '',
  seo_title text not null default '',
  seo_description text not null default '',
  tags text[] not null default '{}',
  sku text not null,
  price_bdt numeric(12, 2) not null check (price_bdt > 0),
  compare_at_price_bdt numeric(12, 2),
  images jsonb not null default '[]'::jsonb,
  promo_video_url text,
  variants jsonb not null default '[]'::jsonb,
  featured boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_products_active on public.products(is_active);

-- 4. Product variant live stock table (locked FOR UPDATE during checkout)
create table if not exists public.product_stock (
  id text primary key,
  product_id text not null references public.products(id) on delete cascade,
  variant_id text not null,
  stock integer not null check (stock >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists idx_product_stock_product on public.product_stock(product_id);

-- 5. Promo landing funnels
create table if not exists public.promo_pages (
  id text primary key,
  slug text not null unique,
  title_bn text not null,
  title_en text not null,
  eyebrow_bn text not null default '',
  eyebrow_en text not null default '',
  subtitle_bn text not null default '',
  subtitle_en text not null default '',
  product_id text not null,
  offer_price_bdt numeric(12, 2) not null check (offer_price_bdt > 0),
  benefits_bn jsonb not null default '[]'::jsonb,
  benefits_en jsonb not null default '[]'::jsonb,
  hero_image_url text not null default '',
  promo_video_caption_bn text not null default '',
  promo_video_caption_en text not null default '',
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Customers (strictly PII isolated)
create table if not exists public.customers (
  uid uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  phone text not null default '',
  default_address text not null default '',
  default_city text not null default 'Dhaka',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. Orders (strictly PII isolated)
create table if not exists public.orders (
  id text primary key,
  order_number text not null unique,
  customer_uid uuid references auth.users(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  address text not null,
  city text not null,
  shipping_zone text not null check (shipping_zone in ('dhaka', 'outside_dhaka')),
  items jsonb not null default '[]'::jsonb,
  subtotal_bdt numeric(12, 2) not null check (subtotal_bdt >= 0),
  delivery_fee_bdt numeric(12, 2) not null check (delivery_fee_bdt >= 0),
  total_bdt numeric(12, 2) not null check (total_bdt >= 0),
  payment_method text not null check (payment_method in ('cod', 'bkash', 'nagad', 'rocket', 'card')),
  payment_reference text,
  payment_verification_status text not null default 'pending_cod'
    check (payment_verification_status in ('pending_cod', 'manual_unverified', 'gateway_not_integrated', 'verified')),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_customer on public.orders(customer_uid, created_at desc);

-- 8. Public Order Tracking summary (zero customer PII)
create table if not exists public.order_tracking (
  order_number text primary key,
  status text not null default 'pending',
  payment_method text not null default 'cod',
  payment_verification_status text not null default 'pending_cod',
  city text not null default '',
  item_count integer not null default 1,
  subtotal_bdt numeric(12, 2) not null default 0,
  delivery_fee_bdt numeric(12, 2) not null default 0,
  total_bdt numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. Support tickets (Contact Form & Agent B escalations)
create table if not exists public.support_tickets (
  id text primary key,
  source text not null check (source in ('agent_b', 'contact_form')),
  customer_uid uuid references auth.users(id) on delete set null,
  customer_name text not null,
  customer_contact text not null default '',
  order_number text,
  question text not null,
  agent_reply_summary text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 10. Site settings ('public' storefront CMS vs 'admin_integrations')
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 11. Initial Atomic Checkout & Inventory Decrement RPC (Will be enhanced in migration 004)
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
  p_notes text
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

  insert into public.orders (
    id, order_number, customer_uid, customer_name, customer_phone, customer_email,
    address, city, shipping_zone, items, subtotal_bdt, delivery_fee_bdt, total_bdt,
    payment_method, payment_reference, payment_verification_status, status, notes
  ) values (
    p_order_id, p_order_number, p_customer_uid, p_customer_name, p_customer_phone, p_customer_email,
    p_address, p_city, p_shipping_zone, p_items, p_subtotal_bdt, p_delivery_fee_bdt, p_total_bdt,
    p_payment_method, p_payment_reference, coalesce(p_payment_verification_status, 'pending_cod'), 'pending', p_notes
  );

  insert into public.order_tracking (
    order_number, status, payment_method, payment_verification_status,
    city, item_count, subtotal_bdt, delivery_fee_bdt, total_bdt
  ) values (
    p_order_number, 'pending', p_payment_method, coalesce(p_payment_verification_status, 'pending_cod'),
    p_city, greatest(1, v_item_count), p_subtotal_bdt, p_delivery_fee_bdt, p_total_bdt
  );
end;
$$;

grant execute on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, numeric, numeric, numeric, text, text, text, text
) to anon, authenticated;

-- 12. Enable Row-Level Security on ALL tables
alter table public.admins enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_stock enable row level security;
alter table public.promo_pages enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_tracking enable row level security;
alter table public.support_tickets enable row level security;
alter table public.site_settings enable row level security;

-- Admins Policies
drop policy if exists "admins_select" on public.admins;
create policy "admins_select" on public.admins for select using (public.is_fuglu_admin());
drop policy if exists "admins_write" on public.admins;
create policy "admins_write" on public.admins for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Categories Policies
drop policy if exists "categories_public_read" on public.categories;
create policy "categories_public_read" on public.categories for select
  using (is_active = true or public.is_fuglu_admin());
drop policy if exists "categories_admin_insert" on public.categories;
create policy "categories_admin_insert" on public.categories for insert
  with check (public.is_fuglu_admin());
drop policy if exists "categories_admin_update" on public.categories;
create policy "categories_admin_update" on public.categories for update
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());
drop policy if exists "categories_admin_delete_noncore" on public.categories;
create policy "categories_admin_delete_noncore" on public.categories for delete
  using (public.is_fuglu_admin() and is_core = false);

-- Products Policies
drop policy if exists "products_public_read" on public.products;
create policy "products_public_read" on public.products for select
  using (is_active = true or public.is_fuglu_admin());
drop policy if exists "products_admin_write" on public.products;
create policy "products_admin_write" on public.products for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Product Stock Policies
drop policy if exists "product_stock_public_read" on public.product_stock;
create policy "product_stock_public_read" on public.product_stock for select using (true);
drop policy if exists "product_stock_admin_write" on public.product_stock;
create policy "product_stock_admin_write" on public.product_stock for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Promo Pages Policies
drop policy if exists "promo_pages_public_read" on public.promo_pages;
create policy "promo_pages_public_read" on public.promo_pages for select
  using (is_published = true or public.is_fuglu_admin());
drop policy if exists "promo_pages_admin_write" on public.promo_pages;
create policy "promo_pages_admin_write" on public.promo_pages for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Customers Policies
drop policy if exists "customers_owner_or_admin_read" on public.customers;
create policy "customers_owner_or_admin_read" on public.customers for select
  using (auth.uid() = uid or public.is_fuglu_admin());
drop policy if exists "customers_owner_insert" on public.customers;
create policy "customers_owner_insert" on public.customers for insert
  with check (auth.uid() = uid or public.is_fuglu_admin());
drop policy if exists "customers_owner_update" on public.customers;
create policy "customers_owner_update" on public.customers for update
  using (auth.uid() = uid or public.is_fuglu_admin())
  with check (auth.uid() = uid or public.is_fuglu_admin());
drop policy if exists "customers_admin_delete" on public.customers;
create policy "customers_admin_delete" on public.customers for delete
  using (public.is_fuglu_admin());

-- Orders Policies
drop policy if exists "orders_owner_or_admin_read" on public.orders;
create policy "orders_owner_or_admin_read" on public.orders for select
  using (auth.uid() = customer_uid or public.is_fuglu_admin());
drop policy if exists "orders_admin_write" on public.orders;
create policy "orders_admin_write" on public.orders for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Order Tracking Policies
drop policy if exists "order_tracking_public_read" on public.order_tracking;
create policy "order_tracking_public_read" on public.order_tracking for select using (true);
drop policy if exists "order_tracking_admin_write" on public.order_tracking;
create policy "order_tracking_admin_write" on public.order_tracking for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- Support Tickets Policies
drop policy if exists "support_tickets_public_create" on public.support_tickets;
create policy "support_tickets_public_create" on public.support_tickets for insert
  with check (status = 'open');
drop policy if exists "support_tickets_read" on public.support_tickets;
create policy "support_tickets_read" on public.support_tickets for select
  using (public.is_fuglu_admin() or (auth.uid() is not null and auth.uid() = customer_uid));
drop policy if exists "support_tickets_admin_update" on public.support_tickets;
create policy "support_tickets_admin_update" on public.support_tickets for update
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());
drop policy if exists "support_tickets_admin_delete" on public.support_tickets;
create policy "support_tickets_admin_delete" on public.support_tickets for delete
  using (public.is_fuglu_admin());

-- Site Settings Policies
drop policy if exists "site_settings_read" on public.site_settings;
create policy "site_settings_read" on public.site_settings for select
  using (key = 'public' or public.is_fuglu_admin());
drop policy if exists "site_settings_admin_write" on public.site_settings;
create policy "site_settings_admin_write" on public.site_settings for all
  using (public.is_fuglu_admin()) with check (public.is_fuglu_admin());

-- 13. Enable Realtime updates for product_stock deltas
alter publication supabase_realtime add table public.product_stock;
