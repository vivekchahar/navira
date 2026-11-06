BEGIN;

-- SECTION 1: PREFLIGHT AND IDEMPOTENCY TABLE

DO $preflight$
BEGIN
  IF to_regclass('public.products') IS NULL
     OR to_regclass('public.product_variants') IS NULL
     OR to_regclass('public.product_purchase_units') IS NULL
     OR to_regclass('public.admin_users') IS NULL
     OR to_regclass('public.order_items') IS NULL
  THEN
    RAISE EXCEPTION 'Preflight failed: required Navira tables are missing';
  END IF;

  IF to_regclass('public.admin_product_creation_requests') IS NOT NULL THEN
    RAISE EXCEPTION
      'Preflight stopped: admin_product_creation_requests already exists; inspect its schema';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_create_product_with_variants',
        'admin_convert_simple_product_to_first_variant',
        'admin_archive_product_variant',
        'admin_restore_product_variant'
      )
  ) THEN
    RAISE EXCEPTION
      'Preflight stopped: a target RPC already exists; inspect before proceeding';
  END IF;
END;
$preflight$;

CREATE TABLE public.admin_product_creation_requests (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_payload jsonb NOT NULL,
  product_id uuid NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id),
  UNIQUE (product_id)
);

ALTER TABLE public.admin_product_creation_requests
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_product_creation_requests
  FROM PUBLIC, anon, authenticated;

-- END SECTION 1

-- ============================================================
-- SECTION 2: CREATE PRODUCT WITH VARIANTS
-- ============================================================

CREATE FUNCTION public.admin_create_product_with_variants(
  p_name_en text,
  p_name_hi text,
  p_category text,
  p_variants jsonb,
  p_image_url text,
  p_is_available boolean,
  p_request_id uuid
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_request_payload jsonb;
  v_request public.admin_product_creation_requests;
  v_product public.products;
  v_created_variant public.product_variants;
  v_variant_input jsonb;
  v_default_price numeric(12,2);
  v_sort_order integer := 0;
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins
    WHERE admins.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(btrim(COALESCE(p_name_en, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_name_hi, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_category, '')), '') IS NULL
     OR p_is_available IS NULL
     OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'Product names, category, availability and request ID are required';
  END IF;

  IF jsonb_typeof(p_variants) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Varieties must be passed as a JSON array';
  END IF;

  IF jsonb_array_length(p_variants) = 0 THEN
    RAISE EXCEPTION 'At least one variety is required';
  END IF;

  IF p_image_url IS NOT NULL
     AND p_image_url !~ '^products/[^/]+$' THEN
    RAISE EXCEPTION 'Product image path is invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS x(value)
    WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(x.value->'name_en') IS DISTINCT FROM 'string'
       OR jsonb_typeof(x.value->'name_hi') IS DISTINCT FROM 'string'
       OR jsonb_typeof(x.value->'is_available') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(x.value->'is_archived') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(x.value->'sort_order') IS DISTINCT FROM 'number'
       OR x.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN x.value->>'sort_order' ~ '^(0|[1-9][0-9]*)$'
            THEN length(x.value->>'sort_order') > 10
              OR (length(x.value->>'sort_order') = 10
                  AND x.value->>'sort_order' > '2147483647')
            ELSE false
          END
       OR jsonb_typeof(x.value->'purchase_units') IS DISTINCT FROM 'array'
       OR jsonb_array_length(
            CASE WHEN jsonb_typeof(x.value->'purchase_units') = 'array'
              THEN x.value->'purchase_units'
              ELSE '[]'::jsonb
            END
          ) = 0
  ) THEN
    RAISE EXCEPTION 'Invalid variety data or missing purchase units';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS v(value)
    CROSS JOIN LATERAL jsonb_array_elements(
      v.value->'purchase_units'
    ) AS u(value)
    WHERE jsonb_typeof(u.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(u.value->'unit_name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(u.value->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(u.value->'is_active') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(u.value->'sort_order') IS DISTINCT FROM 'number'
       OR u.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN u.value->>'sort_order' ~ '^(0|[1-9][0-9]*)$'
            THEN length(u.value->>'sort_order') > 10
              OR (length(u.value->>'sort_order') = 10
                  AND u.value->>'sort_order' > '2147483647')
            ELSE false
          END
       OR (u.value ? 'option_id'
           AND u.value->'option_id' <> 'null'::jsonb)
  ) THEN
    RAISE EXCEPTION 'New product purchase units cannot contain existing IDs or invalid fields';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS v(value)
    WHERE length(btrim(v.value->>'name_en')) NOT BETWEEN 1 AND 100
       OR length(btrim(v.value->>'name_hi')) NOT BETWEEN 1 AND 100
  ) THEN
    RAISE EXCEPTION 'Variety names must contain 1 to 100 characters';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS v(value)
    CROSS JOIN LATERAL jsonb_array_elements(v.value->'purchase_units') AS u(value)
    WHERE length(btrim(u.value->>'unit_name')) NOT BETWEEN 1 AND 40
       OR (u.value->>'price')::numeric <= 0
       OR (u.value->>'price')::numeric > 10000000
       OR (u.value->>'price')::numeric <> round((u.value->>'price')::numeric, 2)
  ) THEN
    RAISE EXCEPTION 'Purchase-unit names or prices are outside the allowed range';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS v(value)
    CROSS JOIN LATERAL jsonb_array_elements(v.value->'purchase_units') AS u(value)
    GROUP BY v.value, lower(btrim(u.value->>'unit_name'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate purchase-unit names within a variety are not allowed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS v(value)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v.value->'purchase_units') AS u(value)
      WHERE u.value->>'is_active' = 'true'
    )
  ) THEN
    RAISE EXCEPTION 'Every variety must have at least one active purchase unit';
  END IF;

  v_request_payload := jsonb_build_object(
    'name_en', btrim(p_name_en),
    'name_hi', btrim(p_name_hi),
    'category', btrim(p_category),
    'variants', p_variants,
    'image_url', NULLIF(btrim(p_image_url), ''),
    'is_available', p_is_available
  );

  INSERT INTO public.admin_product_creation_requests (
    user_id, request_id, request_payload
  )
  VALUES (v_user_id, p_request_id, v_request_payload)
  ON CONFLICT (user_id, request_id) DO NOTHING;

  SELECT r.*
  INTO v_request
  FROM public.admin_product_creation_requests AS r
  WHERE r.user_id = v_user_id
    AND r.request_id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unable to establish product creation request';
  END IF;

  IF v_request.request_payload IS DISTINCT FROM v_request_payload THEN
    RAISE EXCEPTION 'Request ID was already used with different product details';
  END IF;

  IF v_request.product_id IS NOT NULL THEN
    SELECT p.* INTO v_product
    FROM public.products AS p
    WHERE p.id = v_request.product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product for this request no longer exists';
    END IF;

    RETURN v_product;
  END IF;

  SELECT u.price
  INTO v_default_price
  FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS v(value, ordinal)
  CROSS JOIN LATERAL jsonb_to_recordset(v.value->'purchase_units')
    AS u(unit_name text, price numeric, is_active boolean, sort_order integer)
  WHERE v.value->>'is_archived' = 'false'
    AND u.is_active = true
  ORDER BY v.ordinal, u.sort_order, lower(btrim(u.unit_name))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active purchase unit exists for a non-archived variety';
  END IF;

  INSERT INTO public.products (
    id, name_en, name_hi, category, unit, price, image_url,
    is_available, is_archived, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(),
    btrim(p_name_en),
    btrim(p_name_hi),
    btrim(p_category),
    'kg',
    v_default_price,
    NULLIF(btrim(p_image_url), ''),
    p_is_available,
    false,
    now(),
    now()
  )
  RETURNING * INTO v_product;

  FOR v_variant_input IN
    SELECT x.value
    FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS x(value, ordinal)
    ORDER BY x.ordinal
  LOOP
    v_created_variant := public.admin_create_product_variant(
      v_product.id,
      v_variant_input->>'name_en',
      v_variant_input->>'name_hi',
      (v_variant_input->>'is_available')::boolean,
      (v_variant_input->>'sort_order')::integer,
      v_variant_input->'purchase_units'
    );

    IF (v_variant_input->>'is_archived')::boolean THEN
      PERFORM public.admin_archive_product_variant(v_created_variant.id);
    END IF;

    v_sort_order := v_sort_order + 1;
  END LOOP;

  UPDATE public.admin_product_creation_requests
  SET product_id = v_product.id
  WHERE user_id = v_user_id
    AND request_id = p_request_id;

  RETURN v_product;
END;
$function$;

ALTER FUNCTION public.admin_create_product_with_variants(
  text, text, text, jsonb, text, boolean, uuid
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_create_product_with_variants(
  text, text, text, jsonb, text, boolean, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_create_product_with_variants(
  text, text, text, jsonb, text, boolean, uuid
) TO authenticated;

-- END SECTION 2


-- ============================================================
-- SECTION 3: ARCHIVE AND RESTORE VARIANTS
-- ============================================================

CREATE FUNCTION public.admin_archive_product_variant(p_variant_id uuid)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product_id uuid;
  v_variant public.product_variants;
  v_lock_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF p_variant_id IS NULL THEN
    RAISE EXCEPTION 'A variant ID is required';
  END IF;

  SELECT variants.product_id INTO v_product_id
  FROM public.product_variants AS variants
  WHERE variants.id = p_variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found';
  END IF;

  PERFORM products.id
  FROM public.products AS products
  WHERE products.id = v_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  SELECT variants.* INTO v_variant
  FROM public.product_variants AS variants
  WHERE variants.id = p_variant_id
    AND variants.product_id = v_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found';
  END IF;

  FOR v_lock_id IN
    SELECT units.id
    FROM public.product_purchase_units AS units
    WHERE units.product_id = v_product_id
      AND units.variant_id = p_variant_id
    ORDER BY units.id
  LOOP
    PERFORM units.id
    FROM public.product_purchase_units AS units
    WHERE units.id = v_lock_id
    FOR UPDATE;
  END LOOP;

  UPDATE public.product_variants
  SET is_archived = true,
      updated_at = now()
  WHERE id = p_variant_id
    AND product_id = v_product_id
  RETURNING * INTO v_variant;

  RETURN v_variant;
END;
$function$;

ALTER FUNCTION public.admin_archive_product_variant(uuid)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_archive_product_variant(uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_archive_product_variant(uuid)
  TO authenticated;


CREATE FUNCTION public.admin_restore_product_variant(p_variant_id uuid)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product_id uuid;
  v_variant public.product_variants;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF p_variant_id IS NULL THEN
    RAISE EXCEPTION 'A variant ID is required';
  END IF;

  SELECT variants.product_id INTO v_product_id
  FROM public.product_variants AS variants
  WHERE variants.id = p_variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found';
  END IF;

  PERFORM products.id
  FROM public.products AS products
  WHERE products.id = v_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  SELECT variants.* INTO v_variant
  FROM public.product_variants AS variants
  WHERE variants.id = p_variant_id
    AND variants.product_id = v_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found';
  END IF;

  PERFORM units.id
  FROM public.product_purchase_units AS units
  WHERE units.product_id = v_product_id
    AND units.variant_id = p_variant_id
  ORDER BY units.id
  FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = v_product_id
      AND units.variant_id = p_variant_id
      AND units.is_active = true
      AND units.price > 0
      AND NULLIF(btrim(units.unit_name), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Variant must have an active valid purchase unit before it can be restored';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = v_product_id
      AND units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Parent-level and variant-level purchase units cannot be mixed for the same product';
  END IF;

  UPDATE public.product_variants
  SET is_archived = false,
      updated_at = now()
  WHERE id = p_variant_id
    AND product_id = v_product_id
  RETURNING * INTO v_variant;

  RETURN v_variant;
END;
$function$;

ALTER FUNCTION public.admin_restore_product_variant(uuid)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_restore_product_variant(uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_restore_product_variant(uuid)
  TO authenticated;

-- END SECTION 3



-- SECTION 4: SIMPLE PRODUCT TO FIRST VARIETY CONVERSION
CREATE FUNCTION public.admin_convert_simple_product_to_first_variant(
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
  v_parent_unit_count integer;
  v_parent_unit_ids uuid[];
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

  SELECT count(*)
  INTO v_parent_unit_count
  FROM public.product_purchase_units AS units
  WHERE units.product_id = p_product_id
    AND units.variant_id IS NULL;

  SELECT array_agg(units.id ORDER BY units.id)
  INTO v_parent_unit_ids
  FROM public.product_purchase_units AS units
  WHERE units.product_id = p_product_id
    AND units.variant_id IS NULL;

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

  IF NOT EXISTS (
    SELECT 1
    FROM public.products AS products
    WHERE products.id = p_product_id
      AND products.unit IS NOT DISTINCT FROM v_product.unit
      AND products.price IS NOT DISTINCT FROM v_product.price
  ) THEN
    RAISE EXCEPTION 'Conversion failed: legacy product unit or price changed';
  END IF;

  IF (
    SELECT count(*)
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id = v_variant.id
  ) <> v_parent_unit_count + (
    SELECT count(*)
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.option_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Conversion failed: purchase-unit records were lost or duplicated';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    LEFT JOIN public.product_purchase_units AS units
      ON units.product_id = p_product_id
     AND units.variant_id = v_variant.id
     AND units.unit_name = btrim(options.unit_name)
     AND units.price = options.price
     AND units.is_active = options.is_active
     AND units.sort_order = options.sort_order
    WHERE options.option_id IS NULL
      AND units.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Conversion failed: newly inserted purchase-unit postcondition failed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    JOIN public.product_purchase_units AS units
      ON units.id = options.option_id
    WHERE options.option_id IS NOT NULL
      AND (
        units.product_id IS DISTINCT FROM p_product_id
        OR units.variant_id IS DISTINCT FROM v_variant.id
        OR units.unit_name IS DISTINCT FROM btrim(options.unit_name)
        OR units.price IS DISTINCT FROM options.price
        OR units.is_active IS DISTINCT FROM options.is_active
        OR units.sort_order IS DISTINCT FROM options.sort_order
      )
  ) THEN
    RAISE EXCEPTION 'Conversion failed: submitted purchase-unit postcondition failed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id = v_variant.id
      AND NOT units.is_active
      AND units.id IN (
        SELECT options.option_id
        FROM jsonb_to_recordset(p_units)
          AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
        WHERE options.option_id IS NOT NULL
          AND options.is_active
      )
  ) THEN
    RAISE EXCEPTION 'Conversion failed: submitted active purchase unit is inactive';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_parent_unit_ids) AS original_unit(id)
    LEFT JOIN public.product_purchase_units AS units
      ON units.id = original_unit.id
    WHERE units.id IS NULL
       OR units.variant_id IS DISTINCT FROM v_variant.id
       OR (
         units.id NOT IN (
           SELECT options.option_id
           FROM jsonb_to_recordset(p_units)
             AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
           WHERE options.option_id IS NOT NULL
         )
         AND units.is_active
       )
  ) THEN
    RAISE EXCEPTION 'Conversion failed: omitted historical purchase unit postcondition failed';
  END IF;

  RETURN v_variant;
END;
$function$;

ALTER FUNCTION public.admin_convert_simple_product_to_first_variant(
  uuid,
  text,
  text,
  boolean,
  integer,
  jsonb
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_convert_simple_product_to_first_variant(
  uuid,
  text,
  text,
  boolean,
  integer,
  jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_convert_simple_product_to_first_variant(
  uuid,
  text,
  text,
  boolean,
  integer,
  jsonb
) TO authenticated;

-- END SECTION 4


-- SECTION 5: PRODUCT VARIANT READ POLICIES
DO $policy_preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class AS relations
    JOIN pg_namespace AS namespaces
      ON namespaces.oid = relations.relnamespace
    WHERE namespaces.nspname = 'public'
      AND relations.relname = 'product_variants'
      AND relations.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product_variants RLS must already be enabled';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_policy AS policies
    WHERE policies.polrelid = 'public.product_variants'::regclass
      AND policies.polname IN (
        'buyers_can_read_visible_variants',
        'admins_can_read_all_variants'
      )
  ) THEN
    RAISE EXCEPTION 'Preflight failed: a target product_variants policy already exists';
  END IF;
END;
$policy_preflight$;

CREATE POLICY buyers_can_read_visible_variants
ON public.product_variants
FOR SELECT
TO anon, authenticated
USING (
  is_archived = false
  AND is_available = true
  AND EXISTS (
    SELECT 1
    FROM public.products AS products
    WHERE products.id = product_variants.product_id
      AND products.is_available = true
      AND products.is_archived = false
  )
);

CREATE POLICY admins_can_read_all_variants
ON public.product_variants
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  )
);

-- END SECTION 5

-- SECTION 6: FINAL POSTFLIGHT VERIFICATION
DO $postflight$
DECLARE
  v_function record;
  v_oid oid;
  v_config text[];
  v_expected_functions integer := 4;
  v_verified_functions integer := 0;
BEGIN
  FOR v_function IN
    SELECT *
    FROM (VALUES
      ('admin_create_product_with_variants',
       'public.admin_create_product_with_variants(text,text,text,jsonb,text,boolean,uuid)',
       '25 25 25 3802 25 16 2950'::oidvector,
       'public.products'::regtype),
      ('admin_convert_simple_product_to_first_variant',
       'public.admin_convert_simple_product_to_first_variant(uuid,text,text,boolean,integer,jsonb)',
       '2950 25 25 16 23 3802'::oidvector,
       'public.product_variants'::regtype),
      ('admin_archive_product_variant',
       'public.admin_archive_product_variant(uuid)',
       '2950'::oidvector,
       'public.product_variants'::regtype),
      ('admin_restore_product_variant',
       'public.admin_restore_product_variant(uuid)',
       '2950'::oidvector,
       'public.product_variants'::regtype)
    ) AS expected(name, signature, argument_types, return_type)
  LOOP
    v_oid := to_regprocedure(v_function.signature);

    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'Postflight failed: missing function %', v_function.signature;
    END IF;

    SELECT functions.proconfig
    INTO v_config
    FROM pg_proc AS functions
    WHERE functions.oid = v_oid
      AND functions.prorettype = v_function.return_type
      AND functions.proargtypes = v_function.argument_types
      AND functions.prosecdef
      AND pg_get_userbyid(functions.proowner) = 'postgres';

    IF NOT FOUND
       OR NOT coalesce(v_config @> ARRAY['search_path=pg_catalog, pg_temp'], false) THEN
      RAISE EXCEPTION 'Postflight failed: security, owner, signature, return type, or search_path invalid for %',
        v_function.signature;
    END IF;

    IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE')
       OR EXISTS (
         SELECT 1
         FROM pg_proc AS functions,
              aclexplode(COALESCE(
                functions.proacl,
                acldefault('f', functions.proowner)
              )) AS privileges
         WHERE functions.oid = v_oid
           AND privileges.privilege_type = 'EXECUTE'
           AND privileges.grantee IN (0, 'anon'::regrole)
       ) THEN
      RAISE EXCEPTION 'Postflight failed: execution privileges invalid for %',
        v_function.signature;
    END IF;

    v_verified_functions := v_verified_functions + 1;
  END LOOP;

  IF v_verified_functions <> v_expected_functions THEN
    RAISE EXCEPTION 'Postflight failed: not all expected functions were verified';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class AS relations
    JOIN pg_namespace AS namespaces
      ON namespaces.oid = relations.relnamespace
    WHERE namespaces.nspname = 'public'
      AND relations.relname = 'admin_product_creation_requests'
      AND relations.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Postflight failed: idempotency table missing or RLS disabled';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_policy AS policies
    WHERE policies.polrelid = 'public.product_variants'::regclass
      AND policies.polname IN (
        'buyers_can_read_visible_variants',
        'admins_can_read_all_variants'
      )
  ) <> 2 THEN
    RAISE EXCEPTION 'Postflight failed: expected product_variants policies are missing';
  END IF;

  IF NOT (
    SELECT relations.relrowsecurity
    FROM pg_class AS relations
    WHERE relations.oid = 'public.product_variants'::regclass
  ) THEN
    RAISE EXCEPTION 'Postflight failed: product_variants RLS is disabled';
  END IF;
END;
$postflight$;

NOTIFY pgrst, 'reload schema';

COMMIT;
