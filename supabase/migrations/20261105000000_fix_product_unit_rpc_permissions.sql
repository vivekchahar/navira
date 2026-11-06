BEGIN;

CREATE OR REPLACE FUNCTION public.admin_create_product_with_units(p_name_en text, p_name_hi text, p_category text, p_units jsonb, p_image_url text DEFAULT NULL::text, p_is_available boolean DEFAULT true)
 RETURNS products
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$

DECLARE

  v_product public.products;

  v_default_unit text;

  v_default_price numeric(12, 2);

BEGIN

  IF auth.uid() IS NULL OR NOT EXISTS (

    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()

  ) THEN

    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';

  END IF;



  IF NULLIF(btrim(p_name_en), '') IS NULL

     OR NULLIF(btrim(p_name_hi), '') IS NULL

     OR NULLIF(btrim(p_category), '') IS NULL THEN

    RAISE EXCEPTION 'English name, Hindi name and category are required';

  END IF;

  IF p_is_available IS NULL THEN

    RAISE EXCEPTION 'Product availability is required';

  END IF;

  IF jsonb_typeof(p_units) IS DISTINCT FROM 'array'

     OR jsonb_array_length(p_units) = 0 THEN

    RAISE EXCEPTION 'At least one purchase unit is required';

  END IF;


  -- Validate JSON types before jsonb_to_recordset performs SQL type coercion.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_units) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'unit_name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(elements.value->'is_active') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order') IS DISTINCT FROM 'number'
       OR CASE
            WHEN (elements.value->>'sort_order') ~ '^(0|[1-9][0-9]*)$'
            THEN (elements.value->>'sort_order')::numeric > 2147483647
            ELSE true
          END
  ) THEN
    RAISE EXCEPTION 'Each purchase unit must contain a string unit_name, numeric price, boolean is_active, and non-negative 32-bit integer sort_order';
  END IF;

  IF EXISTS (

    SELECT 1

    FROM jsonb_to_recordset(p_units)

      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)

    WHERE NULLIF(btrim(options.unit_name), '') IS NULL

       OR length(btrim(options.unit_name)) > 40

       OR options.price IS NULL

       OR options.price <= 0

       OR options.price > 10000000

       OR options.price <> round(options.price, 2)

       OR options.is_active IS NULL

       OR options.sort_order IS NULL

       OR options.sort_order < 0

  ) OR EXISTS (

    SELECT 1

    FROM jsonb_to_recordset(p_units)

      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)

    GROUP BY lower(btrim(options.unit_name))

    HAVING count(*) > 1

  ) OR NOT EXISTS (

    SELECT 1

    FROM jsonb_to_recordset(p_units)

      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)

    WHERE options.is_active = true

  ) THEN

    RAISE EXCEPTION 'Purchase units must have unique labels, valid independent prices, and at least one active option';

  END IF;



  SELECT btrim(options.unit_name), options.price

  INTO v_default_unit, v_default_price

  FROM jsonb_to_recordset(p_units)

    AS options(unit_name text, price numeric, is_active boolean, sort_order integer)

  WHERE options.is_active = true

  ORDER BY options.sort_order, options.unit_name

  LIMIT 1;



  INSERT INTO public.products (

    id, name_en, name_hi, category, unit, price, image_url,

    is_available, is_archived, created_at, updated_at

  )

  VALUES (

    gen_random_uuid(), btrim(p_name_en), btrim(p_name_hi), btrim(p_category),

    v_default_unit, v_default_price, NULLIF(btrim(p_image_url), ''),

    p_is_available, false, now(), now()

  )

  RETURNING * INTO v_product;



  INSERT INTO public.product_purchase_units (product_id, unit_name, price, is_active, sort_order)

  SELECT v_product.id, btrim(options.unit_name), options.price, options.is_active, options.sort_order

  FROM jsonb_to_recordset(p_units)

    AS options(unit_name text, price numeric, is_active boolean, sort_order integer)

  ORDER BY options.sort_order, options.unit_name;



  RETURN v_product;

END;

$function$

CREATE OR REPLACE FUNCTION public.admin_save_product_purchase_units(p_product_id uuid, p_units jsonb)
 RETURNS SETOF product_purchase_units
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$

DECLARE

  v_product public.products;

  v_option record;

  v_saved public.product_purchase_units;

  v_active_unit text;

  v_active_price numeric(12, 2);

  v_lock_id uuid;

BEGIN

  IF auth.uid() IS NULL OR NOT EXISTS (

    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()

  ) THEN

    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';

  END IF;

  IF p_product_id IS NULL THEN

    RAISE EXCEPTION 'A product ID is required';

  END IF;



  SELECT products.* INTO v_product

  FROM public.products AS products

  WHERE products.id = p_product_id

  FOR UPDATE;

  IF NOT FOUND THEN

    RAISE EXCEPTION 'Product not found';

  END IF;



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

  IF EXISTS (

    SELECT 1

    FROM public.product_variants AS variants

    WHERE variants.product_id = p_product_id

  ) THEN

    RAISE EXCEPTION 'Products with variants cannot use parent-level purchase units';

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



  IF p_units IS NULL OR jsonb_typeof(p_units) IS DISTINCT FROM 'array' THEN

    RAISE EXCEPTION 'Purchase units must be passed as a JSON array';

  END IF;

  IF jsonb_array_length(p_units) = 0 THEN

    RAISE EXCEPTION 'At least one purchase unit is required';

  END IF;




  -- Validate JSON types before jsonb_to_recordset performs SQL type coercion.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_units) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'unit_name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(elements.value->'is_active') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order') IS DISTINCT FROM 'number'
       OR (
            elements.value ? 'option_id'
            AND jsonb_typeof(elements.value->'option_id') NOT IN ('null', 'string')
          )
       OR CASE
            WHEN (elements.value->>'sort_order') ~ '^(0|[1-9][0-9]*)$'
            THEN (elements.value->>'sort_order')::numeric > 2147483647
            ELSE true
          END
  ) THEN
    RAISE EXCEPTION 'Each purchase unit must contain valid JSON field types; option_id must be a UUID string or null when supplied';
  END IF;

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

    RAISE EXCEPTION 'Purchase units must have unique labels, valid prices, and at least one active option';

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



  UPDATE public.product_purchase_units

  SET is_active = false,

      updated_at = now()

  WHERE public.product_purchase_units.product_id = p_product_id

    AND public.product_purchase_units.variant_id IS NULL;



  FOR v_option IN

    SELECT *

    FROM jsonb_to_recordset(p_units)

      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)

    ORDER BY options.sort_order, options.unit_name, options.option_id

  LOOP

    IF v_option.option_id IS NULL THEN

      INSERT INTO public.product_purchase_units (

        product_id, variant_id, unit_name, price, is_active, sort_order, updated_at

      )

      VALUES (

        p_product_id, NULL, btrim(v_option.unit_name), v_option.price,

        v_option.is_active, v_option.sort_order, now()

      )

      RETURNING * INTO v_saved;

    ELSE

      UPDATE public.product_purchase_units

      SET unit_name = btrim(v_option.unit_name),

          price = v_option.price,

          is_active = v_option.is_active,

          sort_order = v_option.sort_order,

          updated_at = now()

      WHERE public.product_purchase_units.id = v_option.option_id

        AND public.product_purchase_units.product_id = p_product_id

        AND public.product_purchase_units.variant_id IS NULL

      RETURNING * INTO v_saved;

      IF NOT FOUND THEN

        RAISE EXCEPTION 'Purchase unit does not belong to this product as a parent-level unit';

      END IF;

    END IF;

  END LOOP;



  SELECT units.unit_name, units.price

  INTO v_active_unit, v_active_price

  FROM public.product_purchase_units AS units

  WHERE units.product_id = p_product_id

    AND units.variant_id IS NULL

    AND units.is_active = true

  ORDER BY units.sort_order, units.created_at, units.id

  LIMIT 1;



  UPDATE public.products

  SET unit = v_active_unit,

      price = v_active_price,

      updated_at = now()

  WHERE public.products.id = p_product_id;



  RETURN QUERY

  SELECT units.*

  FROM public.product_purchase_units AS units

  WHERE units.product_id = p_product_id

    AND units.variant_id IS NULL

  ORDER BY units.sort_order, units.created_at, units.id;

END;

$function$

-- Remove the default PUBLIC execution exposure from this admin-only RPC.
REVOKE ALL ON FUNCTION
  public.admin_create_product_with_units(text, text, text, jsonb, text, boolean)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.admin_create_product_with_units(text, text, text, jsonb, text, boolean)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
