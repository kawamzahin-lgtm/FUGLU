-- ============================================================================
-- FUGLU COLLECTION — Migration 009: Atomic Product & Inventory Synchronization
-- Callable only by service_role. Replaces product variants and synchronizes
-- product_stock transactionally without deleting rows before success.
-- ============================================================================

create or replace function public.save_product_atomic(
  p_product jsonb,
  p_variants jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod_id text;
  v_variant record;
  v_var_id text;
  v_var_stock integer;
  v_seen_ids text[] := array[]::text[];
  v_existing_ids text[];
  v_removable_ids text[];
  v_now timestamptz := now();
begin
  -- 1. Extract product id
  v_prod_id := trim(coalesce(p_product->>'id', ''));
  if v_prod_id = '' then
    raise exception 'Product ID is required for atomic save.';
  end if;

  if p_variants is null or jsonb_typeof(p_variants) <> 'array' or jsonb_array_length(p_variants) = 0 then
    raise exception 'At least one product variant is required.';
  end if;

  if jsonb_array_length(p_variants) > 50 then
    raise exception 'Exceeded maximum variant limit (50).';
  end if;

  -- 2. Validate variants: check required id, non-negative stock, and unique variant IDs
  for v_variant in select * from jsonb_to_recordset(p_variants) as x(id text, stock integer)
  loop
    v_var_id := trim(coalesce(v_variant.id, ''));
    if v_var_id = '' then
      raise exception 'Variant ID cannot be empty.';
    end if;
    if v_seen_ids @> array[v_var_id] then
      raise exception 'Duplicate variant ID detected: %', v_var_id;
    end if;
    v_seen_ids := array_append(v_seen_ids, v_var_id);

    v_var_stock := greatest(0, coalesce(v_variant.stock, 0));
  end loop;

  -- 3. Upsert product header row
  insert into public.products (
    id, category_id, subcategory_id, slug, title_bn, title_en,
    subtitle_bn, subtitle_en, description_bn, description_en,
    seo_title, seo_description, tags, sizes, colors, color_options,
    sku, price_bdt, compare_at_price_bdt, images, promo_video_url,
    variants, featured, is_active, updated_at
  ) values (
    v_prod_id,
    nullif(trim(p_product->>'category_id'), ''),
    nullif(trim(p_product->>'subcategory_id'), ''),
    coalesce(nullif(trim(p_product->>'slug'), ''), v_prod_id),
    coalesce(nullif(trim(p_product->>'title_bn'), ''), nullif(trim(p_product->>'title_en'), ''), 'Product'),
    coalesce(nullif(trim(p_product->>'title_en'), ''), nullif(trim(p_product->>'title_bn'), ''), 'Product'),
    coalesce(p_product->>'subtitle_bn', ''),
    coalesce(p_product->>'subtitle_en', ''),
    coalesce(p_product->>'description_bn', ''),
    coalesce(p_product->>'description_en', ''),
    coalesce(p_product->>'seo_title', ''),
    coalesce(p_product->>'seo_description', ''),
    coalesce(p_product->'tags', '[]'::jsonb),
    coalesce(p_product->'sizes', '[]'::jsonb),
    coalesce(p_product->'colors', '[]'::jsonb),
    coalesce(p_product->'color_options', '[]'::jsonb),
    coalesce(nullif(trim(p_product->>'sku'), ''), 'FC-SKU'),
    greatest(1, coalesce((p_product->>'price_bdt')::numeric, 1)),
    nullif(p_product->>'compare_at_price_bdt', '')::numeric,
    coalesce(p_product->'images', '[]'::jsonb),
    nullif(p_product->>'promo_video_url', ''),
    p_variants,
    coalesce((p_product->>'featured')::boolean, true),
    coalesce((p_product->>'is_active')::boolean, true),
    v_now
  )
  on conflict (id) do update set
    category_id = excluded.category_id,
    subcategory_id = excluded.subcategory_id,
    slug = excluded.slug,
    title_bn = excluded.title_bn,
    title_en = excluded.title_en,
    subtitle_bn = excluded.subtitle_bn,
    subtitle_en = excluded.subtitle_en,
    description_bn = excluded.description_bn,
    description_en = excluded.description_en,
    seo_title = excluded.seo_title,
    seo_description = excluded.seo_description,
    tags = excluded.tags,
    sizes = excluded.sizes,
    colors = excluded.colors,
    color_options = excluded.color_options,
    sku = excluded.sku,
    price_bdt = excluded.price_bdt,
    compare_at_price_bdt = excluded.compare_at_price_bdt,
    images = excluded.images,
    promo_video_url = excluded.promo_video_url,
    variants = excluded.variants,
    featured = excluded.featured,
    is_active = excluded.is_active,
    updated_at = v_now;

  -- 4. Upsert stock rows for all current variants (DO NOT delete before upserting replacements)
  for v_variant in select * from jsonb_to_recordset(p_variants) as x(id text, stock integer)
  loop
    v_var_id := trim(v_variant.id);
    v_var_stock := greatest(0, coalesce(v_variant.stock, 0));

    insert into public.product_stock (
      id, product_id, variant_id, stock, updated_at
    ) values (
      v_prod_id || '_' || v_var_id,
      v_prod_id,
      v_var_id,
      v_var_stock,
      v_now
    )
    on conflict (id) do update set
      stock = excluded.stock,
      updated_at = v_now;
  end loop;

  -- 5. Remove stock rows for variants that were explicitly removed in the new variant list
  select array_agg(variant_id) into v_existing_ids
  from public.product_stock
  where product_id = v_prod_id;

  if v_existing_ids is not null then
    select array_agg(x) into v_removable_ids
    from unnest(v_existing_ids) as x
    where not (x = any(v_seen_ids));

    if v_removable_ids is not null then
      delete from public.product_stock
      where product_id = v_prod_id
        and variant_id = any(v_removable_ids);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'productId', v_prod_id,
    'variantCount', array_length(v_seen_ids, 1)
  );
end;
$$;

revoke all on function public.save_product_atomic(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_product_atomic(jsonb, jsonb) to service_role;
