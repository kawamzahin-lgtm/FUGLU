-- ============================================================================
-- FUGLU COLLECTION — Database Integrity Hardening Migration (005)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 + 002 + 003 + 004.
-- Adds database-enforced unique constraint on product_stock (product_id, variant_id)
-- and foreign key constraint on promo_pages (product_id -> products.id) with ON DELETE RESTRICT.
-- ============================================================================

-- 1. Ensure product_stock has a database-enforced unique constraint on (product_id, variant_id)
do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where constraint_schema = 'public'
      and table_name = 'product_stock'
      and constraint_type = 'UNIQUE'
      and constraint_name = 'uq_product_stock_product_variant'
  ) then
    -- Check if there are any duplicate (product_id, variant_id) rows before adding constraint
    if exists (
      select product_id, variant_id
      from public.product_stock
      group by product_id, variant_id
      having count(*) > 1
    ) then
      raise exception 'Cannot add unique constraint on product_stock: duplicate (product_id, variant_id) records exist.';
    end if;

    alter table public.product_stock
      add constraint uq_product_stock_product_variant unique (product_id, variant_id);
  end if;
end $$;

-- 2. Ensure promo_pages.product_id references products.id with ON DELETE RESTRICT
do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where constraint_schema = 'public'
      and table_name = 'promo_pages'
      and constraint_type = 'FOREIGN KEY'
      and constraint_name = 'fk_promo_pages_product'
  ) then
    -- Check if there are any orphan promo_pages referencing non-existent products
    if exists (
      select p.id
      from public.promo_pages p
      where p.product_id not in (select id from public.products)
    ) then
      raise exception 'Cannot add foreign key on promo_pages: orphan records referencing missing product_id exist.';
    end if;

    alter table public.promo_pages
      add constraint fk_promo_pages_product
      foreign key (product_id) references public.products(id)
      on delete restrict;
  end if;
end $$;
