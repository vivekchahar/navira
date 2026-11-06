BEGIN;

CREATE OR REPLACE FUNCTION public.admin_convert_simple_product_to_first_variant(
  p_product_id uuid,
  p_name_en text,
  p_name_hi text,
  p_is_available boolean,
  p_sort_order integer,
  p_units jsonb
)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product public.products;
  v_variant public.product_variants;
  v_option record;
  v_lock_id uuid;
  v_default_price numeric(12, 2);
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF p_product_id IS NULL
     OR NULLIF(btrim(COALESCE(p_name_en, '')), '') IS NULL
     OR length(btrim(p_name_en)) > 100
     OR NULLIF(btrim(COALESCE(p_name_hi, '')), '') IS NULL
     OR length(btrim(p_name_hi)) > 100
     OR p_is_available IS NULL
     OR p_sort_order IS NULL
     OR p_sort_order < 0 THEN
    RAISE EXCEPTION 'Product, valid names, availability, and sort order are required';
  END IF;

  IF p_units IS NULL OR jsonb_typeof(p_units) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Purchase units must be passed as a JSON array';
  END IF;
  IF jsonb_array_length(p_units) = 0 THEN
    RAISE EXCEPTION 'At least one purchase unit is required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_units) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'unit_name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(elements.value->'is_active') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order') IS DISTINCT FROM 'number'
       OR elements.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN elements.value->>'sort_order' ~ '^(0|[1-9][0-9]*)$'
            THEN length(elements.value->>'sort_order') > 10
              OR (
                length(elements.value->>'sort_order') = 10
                AND elements.value->>'sort_order' > '2147483647'
              )
            ELSE false
          END
       OR (elements.value ? 'option_id'
           AND jsonb_typeof(elements.value->'option_id') NOT IN ('null', 'string'))
       OR (jsonb_typeof(elements.value->'option_id') = 'string'
           AND elements.value->>'option_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ) THEN
    RAISE EXCEPTION 'Each purchase unit must have valid names, price, active status, sort order, and option ID';
  END IF;

  SELECT products.*
  INTO v_product
  FROM public.products AS products
  WHERE products.id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;
  IF v_product.is_archived THEN
    RAISE EXCEPTION 'Archived products cannot be converted to varieties';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_variants AS variants
    WHERE variants.product_id = p_product_id
  ) THEN
    RAISE EXCEPTION 'The product already has varieties';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION 'The product has no parent-level purchase units to convert';
  END IF;

  FOR v_lock_id IN
    SELECT units.id
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id IS NULL
    ORDER BY units.id
  LOOP
    PERFORM units.id
    FROM public.product_purchase_units AS units
    WHERE units.id = v_lock_id
    FOR UPDATE;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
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
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    GROUP BY lower(btrim(options.unit_name))
    HAVING count(*) > 1
  )
  OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.option_id IS NOT NULL
    GROUP BY options.option_id
    HAVING count(*) > 1
  )
  OR NOT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.is_active = true
  ) THEN
    RAISE EXCEPTION 'Purchase units must be unique, valid, and include at least one active option';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    LEFT JOIN public.product_purchase_units AS units
      ON units.id = options.option_id
     AND units.product_id = p_product_id
     AND units.variant_id IS NULL
    WHERE options.option_id IS NOT NULL
      AND units.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Purchase unit does not belong to this product as a parent-level unit';
  END IF;

  SELECT options.price
  INTO v_default_price
  FROM jsonb_to_recordset(p_units)
    AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
  WHERE options.is_active = true
  ORDER BY options.sort_order, lower(btrim(options.unit_name))
  LIMIT 1;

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

  UPDATE public.product_purchase_units AS units
  SET is_active = false,
      variant_id = v_variant.id,
      updated_at = now()
  WHERE units.product_id = p_product_id
    AND units.variant_id IS NULL;

  FOR v_option IN
    SELECT options.option_id,
           btrim(options.unit_name) AS unit_name,
           options.price,
           options.is_active,
           options.sort_order
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    ORDER BY options.sort_order, lower(btrim(options.unit_name)), options.option_id
  LOOP
    IF v_option.option_id IS NULL THEN
      INSERT INTO public.product_purchase_units (
        product_id,
        variant_id,
        unit_name,
        price,
        is_active,
        sort_order,
        updated_at
      )
      VALUES (
        p_product_id,
        v_variant.id,
        v_option.unit_name,
        v_option.price,
        v_option.is_active,
        v_option.sort_order,
        now()
      );
    ELSE
      UPDATE public.product_purchase_units AS units
      SET variant_id = v_variant.id,
          unit_name = v_option.unit_name,
          price = v_option.price,
          is_active = v_option.is_active,
          sort_order = v_option.sort_order,
          updated_at = now()
      WHERE units.id = v_option.option_id
        AND units.product_id = p_product_id
        AND units.variant_id = v_variant.id;
    END IF;
  END LOOP;

  UPDATE public.products
  SET price = v_default_price,
      updated_at = now()
  WHERE id = p_product_id;

  RETURN v_variant;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_convert_simple_product_to_first_variant(uuid, text, text, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_convert_simple_product_to_first_variant(uuid, text, text, boolean, integer, jsonb)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
