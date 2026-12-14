-- ============================================================================
-- FUGLU COLLECTION — Migration 011: Order Lifecycle Guards, Atomic Idempotent
-- Stock Restoration & Case-Insensitive Unique Slug Enforcement
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 010.
-- ============================================================================

-- 1. Track idempotent inventory restoration timestamp on orders
alter table public.orders
  add column if not exists stock_restored_at timestamptz;

-- 2. Enforce case-insensitive slug uniqueness when no pre-existing collision exists
do $$
begin
  if not exists (
    select lower(slug) from public.categories group by lower(slug) having count(*) > 1
  ) then
    create unique index if not exists uq_categories_slug_lower
      on public.categories(lower(slug));
  end if;

  if not exists (
    select lower(slug) from public.products group by lower(slug) having count(*) > 1
  ) then
    create unique index if not exists uq_products_slug_lower
      on public.products(lower(slug));
  end if;

  if not exists (
    select lower(slug) from public.promo_pages group by lower(slug) having count(*) > 1
  ) then
    create unique index if not exists uq_promo_pages_slug_lower
      on public.promo_pages(lower(slug));
  end if;
end $$;

-- 3. Atomic Order Status Transition & Idempotent Stock Restoration RPC
create or replace function public.update_order_status_atomic(
  p_order_id text default null,
  p_order_number text default null,
  p_status text default null,
  p_payment_verification_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_id text := nullif(trim(coalesce(p_order_id, '')), '');
  v_clean_num text := nullif(upper(trim(coalesce(p_order_number, ''))), '');
  v_req_status text := nullif(lower(trim(coalesce(p_status, ''))), '');
  v_req_verif text := nullif(lower(trim(coalesce(p_payment_verification_status, ''))), '');
  v_order record;
  v_prev_status text;
  v_next_status text;
  v_next_verif text;
  v_now timestamptz := now();
  v_paid_at timestamptz;
  v_restored_at timestamptz;
  v_stock_restored boolean := false;
  v_should_restore boolean := false;
  v_grp record;
  v_prod record;
  v_new_stock integer;
  v_updated_variants jsonb;
  v_clean_promo text;
begin
  if v_clean_id is null and v_clean_num is null then
    raise exception 'order_id or order_number is required.';
  end if;

  if v_req_status is not null and v_req_status not in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') then
    raise exception 'Invalid order status value: %', v_req_status;
  end if;

  if v_req_verif is not null and v_req_verif not in (
    'pending_cod',
    'manual_unverified',
    'gateway_not_integrated',
    'awaiting_gateway',
    'verified',
    'failed',
    'refunded'
  ) then
    raise exception 'Invalid payment verification status: %', v_req_verif;
  end if;

  if v_clean_id is not null then
    select * into v_order
    from public.orders
    where id = v_clean_id
    for update;
  else
    select * into v_order
    from public.orders
    where order_number = v_clean_num
    for update;
  end if;

  if not found then
    raise exception 'Order not found.';
  end if;

  v_prev_status := lower(coalesce(v_order.status, 'pending'));
  v_next_status := coalesce(v_req_status, v_prev_status);
  v_next_verif := coalesce(v_req_verif, lower(coalesce(v_order.payment_verification_status, 'pending_cod')));

  -- Strict order lifecycle transition guards
  if v_prev_status = 'delivered' and v_next_status <> 'delivered' then
    raise exception 'INVALID_STATUS_TRANSITION: Delivered orders cannot transition to %.', v_next_status;
  end if;
  if v_prev_status = 'cancelled' and v_next_status <> 'cancelled' then
    raise exception 'INVALID_STATUS_TRANSITION: Cancelled orders cannot transition to %.', v_next_status;
  end if;
  if v_prev_status = 'pending' and v_next_status = 'delivered' then
    raise exception 'INVALID_STATUS_TRANSITION: Pending orders must be confirmed or shipped before delivery.';
  end if;

  v_paid_at := case
    when v_next_verif = 'verified' and v_order.paid_at is null then v_now
    else v_order.paid_at
  end;

  v_restored_at := v_order.stock_restored_at;
  v_should_restore := (v_next_status = 'cancelled' or v_next_verif = 'refunded') and v_order.stock_restored_at is null;

  if v_should_restore then
    if jsonb_typeof(v_order.items) = 'array' then
      for v_grp in
        select
          trim(elem ->> 'productId') as product_id,
          trim(elem ->> 'variantId') as variant_id,
          sum(greatest(1, least(20, coalesce((elem ->> 'quantity')::integer, 1))))::integer as qty
        from jsonb_array_elements(v_order.items) as elem
        where nullif(trim(coalesce(elem ->> 'productId', '')), '') is not null
          and nullif(trim(coalesce(elem ->> 'variantId', '')), '') is not null
        group by trim(elem ->> 'productId'), trim(elem ->> 'variantId')
        order by trim(elem ->> 'productId') asc, trim(elem ->> 'variantId') asc
      loop
        select * into v_prod
        from public.products
        where id = v_grp.product_id
        for update;

        if found then
          insert into public.product_stock (id, product_id, variant_id, stock, updated_at)
          values (
            v_grp.product_id || '_' || v_grp.variant_id,
            v_grp.product_id,
            v_grp.variant_id,
            v_grp.qty,
            v_now
          )
          on conflict (id) do update set
            stock = public.product_stock.stock + excluded.stock,
            updated_at = v_now
          returning stock into v_new_stock;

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
        end if;
      end loop;
    end if;

    v_clean_promo := nullif(upper(trim(coalesce(v_order.promo_code, ''))), '');
    if v_clean_promo is not null then
      update public.promo_codes
      set used_count = greatest(0, used_count - 1),
          updated_at = v_now
      where code = v_clean_promo;
    end if;

    v_restored_at := v_now;
    v_stock_restored := true;
  end if;

  update public.orders
  set status = v_next_status,
      payment_verification_status = v_next_verif,
      paid_at = v_paid_at,
      stock_restored_at = v_restored_at,
      updated_at = v_now
  where id = v_order.id;

  return jsonb_build_object(
    'ok', true,
    'id', v_order.id,
    'orderNumber', v_order.order_number,
    'previousStatus', v_prev_status,
    'status', v_next_status,
    'paymentVerificationStatus', v_next_verif,
    'stockRestored', v_stock_restored,
    'stockRestoredAt', v_restored_at
  );
end;
$$;

revoke all on function public.update_order_status_atomic(text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_order_status_atomic(text, text, text, text) to service_role;
