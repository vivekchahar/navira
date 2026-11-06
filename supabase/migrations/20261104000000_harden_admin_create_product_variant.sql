
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_create_product_variant(
  p_product_id uuid,
  p_name_en text,
  p_name_hi text,
  p_is_available boolean DEFAULT true,
  p_sort_order integer DEFAULT 0,
  p_units jsonb DEFAULT NULL
)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product public.products;
  v_variant public.product_variants;
  v_lock_id uuid;
BEGIN
  -- Authorization
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  -- Required fields
  IF p_product_id IS NULL
     OR NULLIF(btrim(COALESCE(p_name_en, '')), '') IS NULL
     OR length(btrim(p_name_en)) > 100
     OR NULLIF(btrim(COALESCE(p_name_hi, '')), '') IS NULL
     OR length(btrim(p_name_hi)) > 100
     OR p_is_available IS NULL
     OR p_sort_order IS NULL
     OR p_sort_order < 0 THEN
    RAISE EXCEPTION
      'Product, valid names, availability, and sort order are required';
  END IF;

  -- Array validation
  IF p_units IS NULL
     OR jsonb_typeof(p_units) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION
      'Variant purchase units must be passed as a JSON array';
  END IF;

  IF jsonb_array_length(p_units) = 0 THEN
    RAISE EXCEPTION
      'At least one purchase unit is required for each variant';
  END IF;

  -- Validate JSON objects and field types before record conversion.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_units) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'unit_name')
            IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'price')
            IS DISTINCT FROM 'number'
       OR jsonb_typeof(elements.value->'is_active')
            IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order')
            IS DISTINCT FROM 'number'
       OR elements.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN elements.value->>'sort_order'
                 ~ '^(0|[1-9][0-9]*)$'
            THEN
              length(elements.value->>'sort_order') > 10
              OR (
                length(elements.value->>'sort_order') = 10
                AND elements.value->>'sort_order' > '2147483647'
              )
            ELSE false
          END
  ) THEN
    RAISE EXCEPTION
      'Each purchase unit must contain valid name, price, active status, and integer sort order';
  END IF;

  -- Lock the parent product first.
  SELECT *
  INTO v_product
  FROM public.products
  WHERE public.products.id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  -- Lock existing varieties in stable order.
  FOR v_lock_id IN
    SELECT variants.id
    FROM public.product_variants AS variants
    WHERE variants.product_id = p_product_id
    ORDER BY variants.id
  LOOP
    PERFORM variants.id
    FROM public.product_variants AS variants
    WHERE variants.id = v_lock_id
    FOR UPDATE;
  END LOOP;

  -- Lock existing purchase units in stable order.
  FOR v_lock_id IN
    SELECT units.id
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
    ORDER BY units.id
  LOOP
    PERFORM units.id
    FROM public.product_purchase_units AS units
    WHERE units.id = v_lock_id
    FOR UPDATE;
  END LOOP;

  -- Prevent mixing parent-level and variety-level units.
  IF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Parent-level and variant-level purchase units cannot be mixed for the same product';
  END IF;

  -- Validate values, duplicates, and active options.
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(
        unit_name text,
        price numeric,
        is_active boolean,
        sort_order integer
      )
    WHERE NULLIF(btrim(options.unit_name), '') IS NULL
       OR length(btrim(options.unit_name)) > 40
       OR options.price IS NULL
       OR options.price <= 0
       OR options.price > 10000000
       OR options.price <> round(options.price, 2)
       OR options.is_active IS NULL
       OR options.sort_order IS NULL
       OR options.sort_order < 0
  )
  OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(
        unit_name text,
        price numeric,
        is_active boolean,
        sort_order integer
      )
    GROUP BY lower(btrim(options.unit_name))
    HAVING count(*) > 1
  )
  OR NOT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(
        unit_name text,
        price numeric,
        is_active boolean,
        sort_order integer
      )
    WHERE options.is_active = true
  ) THEN
    RAISE EXCEPTION
      'Variant purchase units must be unique, valid, and include at least one active option';
  END IF;

  -- Create variety.
  INSERT INTO public.product_variants (
    product_id,
    name_en,
    name_hi,
    is_available,
    is_archived,
    sort_order
  )
  VALUES (
    p_product_id,
    btrim(p_name_en),
    btrim(p_name_hi),
    p_is_available,
    false,
    p_sort_order
  )
  RETURNING * INTO v_variant;

  -- Create purchase units.
  INSERT INTO public.product_purchase_units (
    product_id,
    variant_id,
    unit_name,
    price,
    is_active,
    sort_order,
    created_at,
    updated_at
  )
  SELECT
    v_variant.product_id,
    v_variant.id,
    btrim(options.unit_name),
    options.price,
    options.is_active,
    options.sort_order,
    now(),
    now()
  FROM jsonb_to_recordset(p_units)
    AS options(
      unit_name text,
      price numeric,
      is_active boolean,
      sort_order integer
    )
  ORDER BY
    options.sort_order,
    lower(btrim(options.unit_name));

  RETURN v_variant;
END;
$function$;

REVOKE ALL ON FUNCTION
  public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
