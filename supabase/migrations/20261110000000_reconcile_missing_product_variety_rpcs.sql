-- NAVIRA PRODUCTION REPAIR CANDIDATE
-- Forward-only, preflight-gated, and intentionally does not recreate tables or
-- replay completed structural migrations. Review and apply manually only.
BEGIN;

DO $preflight$
DECLARE
  v_required text[] := ARRAY[
    'products',
    'product_variants',
    'product_purchase_units',
    'admin_users',
    'order_items',
    'admin_product_creation_requests'
  ];
  v_name text;
BEGIN
  FOREACH v_name IN ARRAY v_required LOOP
    IF to_regclass(format('public.%s', v_name)) IS NULL THEN
      RAISE EXCEPTION 'Preflight failed: public.% is missing', v_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'product_id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'name_en' AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'name_hi' AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'is_available' AND data_type = 'boolean'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'is_archived' AND data_type = 'boolean'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_variants'
      AND column_name = 'sort_order' AND data_type = 'integer'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product_variants columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products'
      AND column_name = 'unit' AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products'
      AND column_name = 'price'
      AND data_type = 'numeric'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product default unit/price columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_purchase_units'
      AND column_name = 'variant_id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_purchase_units'
      AND column_name = 'product_id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: purchase-unit variant columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_items'
      AND column_name = 'variant_id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_items'
      AND column_name = 'purchase_unit_id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: order-item variety columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.product_purchase_units'::regclass
      AND contype = 'f'
      AND conname = 'product_purchase_units_variant_product_fkey'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product_purchase_units_variant_product_fkey is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND contype = 'f'
      AND conname = 'order_items_variant_id_fkey'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND contype = 'f'
      AND conname = 'order_items_purchase_unit_id_fkey'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: order-item historical foreign keys are missing';
  END IF;

  IF to_regclass('public.product_variants_product_name_en_unique') IS NULL
     OR to_regclass('public.product_variants_product_name_hi_unique') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: variety-name uniqueness indexes are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.order_items'::regclass
      AND tgname = 'order_items_prevent_snapshot_changes'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Preflight failed: order snapshot immutability trigger is missing';
  END IF;

  IF to_regprocedure('public.admin_save_product_purchase_units(uuid,jsonb)') IS NULL
     OR to_regprocedure('public.admin_update_product_variant(uuid,text,text,boolean,boolean,integer,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: existing RPC signatures are incompatible or missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc
    WHERE oid = to_regprocedure('public.admin_save_product_purchase_units(uuid,jsonb)')
      AND proretset
      AND prorettype = 'public.product_purchase_units'::regtype
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_proc
    WHERE oid = to_regprocedure('public.admin_update_product_variant(uuid,text,text,boolean,boolean,integer,jsonb)')
      AND NOT proretset
      AND prorettype = 'public.product_variants'::regtype
  ) THEN
    RAISE EXCEPTION 'Preflight failed: existing RPC return types are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_product_creation_requests'
      AND column_name = 'user_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_product_creation_requests'
      AND column_name = 'request_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_product_creation_requests'
      AND column_name = 'request_payload'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_product_creation_requests'
      AND column_name = 'product_id'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product creation request columns are incompatible';
  END IF;
END;
$preflight$;

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.product_variants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_variants TO anon, authenticated;

DROP POLICY IF EXISTS buyers_can_read_visible_variants ON public.product_variants;
CREATE POLICY buyers_can_read_visible_variants
ON public.product_variants
FOR SELECT
TO anon, authenticated
USING (
  is_archived = false
  AND is_available = true
  AND EXISTS (
    SELECT 1
    FROM public.products AS parent
    WHERE parent.id = product_variants.product_id
      AND parent.is_available = true
      AND parent.is_archived = false
  )
);

DROP POLICY IF EXISTS admins_can_read_all_variants ON public.product_variants;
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


CREATE OR REPLACE FUNCTION public.admin_create_product_with_variants(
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
  v_default_unit text;
  v_default_price numeric(12, 2);
  v_sort_order integer;
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(btrim(COALESCE(p_name_en, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_name_hi, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_category, '')), '') IS NULL
     OR p_is_available IS NULL
     OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'Product names, category, availability, and request ID are required';
  END IF;
  IF p_variants IS NULL OR jsonb_typeof(p_variants) IS DISTINCT FROM 'array' THEN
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
    FROM jsonb_array_elements(p_variants) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'name_en') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'name_hi') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'is_available') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'is_archived') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order') IS DISTINCT FROM 'number'
       OR elements.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN elements.value->>'sort_order' ~ '^(0|[1-9][0-9]*)$'
              THEN length(elements.value->>'sort_order') > 10
                OR (length(elements.value->>'sort_order') = 10
                    AND elements.value->>'sort_order' > '2147483647')
            ELSE false
          END
       OR jsonb_typeof(elements.value->'purchase_units') IS DISTINCT FROM 'array'
       OR jsonb_array_length(
            CASE
              WHEN jsonb_typeof(elements.value->'purchase_units') = 'array'
                THEN elements.value->'purchase_units'
              ELSE '[]'::jsonb
            END
          ) = 0
  ) THEN
    RAISE EXCEPTION 'Each variety must have valid names, availability, sort order, and purchase units';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS varieties(value)
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(varieties.value->'purchase_units') = 'array'
          THEN varieties.value->'purchase_units'
        ELSE '[]'::jsonb
      END
    ) AS elements(value)
    WHERE jsonb_typeof(elements.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(elements.value->'unit_name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(elements.value->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(elements.value->'is_active') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(elements.value->'sort_order') IS DISTINCT FROM 'number'
       OR elements.value->>'sort_order' !~ '^(0|[1-9][0-9]*)$'
       OR CASE
            WHEN elements.value->>'sort_order' ~ '^(0|[1-9][0-9]*)$'
              THEN length(elements.value->>'sort_order') > 10
                OR (length(elements.value->>'sort_order') = 10
                    AND elements.value->>'sort_order' > '2147483647')
            ELSE false
          END
       OR (elements.value ? 'option_id'
           AND jsonb_typeof(elements.value->'option_id') NOT IN ('null', 'string'))
       OR (elements.value ? 'option_id'
           AND jsonb_typeof(elements.value->'option_id') = 'string'
           AND elements.value->>'option_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       OR (elements.value ? 'option_id'
           AND jsonb_typeof(elements.value->'option_id') = 'string'
           AND elements.value->>'option_id' IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'New product varieties cannot contain malformed or existing purchase-unit IDs';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS elements(value)
    WHERE length(btrim(elements.value->>'name_en')) NOT BETWEEN 1 AND 100
       OR length(btrim(elements.value->>'name_hi')) NOT BETWEEN 1 AND 100
  ) THEN
    RAISE EXCEPTION 'Variety names are outside the allowed range';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_variants) AS varieties(value)
    CROSS JOIN LATERAL jsonb_array_elements(varieties.value->'purchase_units') AS elements(value)
    WHERE length(btrim(elements.value->>'unit_name')) NOT BETWEEN 1 AND 40
       OR (elements.value->>'price')::numeric <= 0
       OR (elements.value->>'price')::numeric > 10000000
       OR (elements.value->>'price')::numeric <> round((elements.value->>'price')::numeric, 2)
  ) THEN
    RAISE EXCEPTION 'Purchase-unit names or prices are outside the allowed range';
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

  SELECT requests.*
  INTO v_request
  FROM public.admin_product_creation_requests AS requests
  WHERE requests.user_id = v_user_id
    AND requests.request_id = p_request_id
  FOR UPDATE;

  IF v_request.request_payload IS DISTINCT FROM v_request_payload THEN
    RAISE EXCEPTION 'Product creation request ID was already used with different details';
  END IF;
  IF v_request.product_id IS NOT NULL THEN
    SELECT products.*
    INTO v_product
    FROM public.products AS products
    WHERE products.id = v_request.product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The product for this creation request no longer exists';
    END IF;
    RETURN v_product;
  END IF;

  SELECT btrim(options.unit_name), options.price
  INTO v_default_unit, v_default_price
  FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS varieties(value, ordinal)
  CROSS JOIN LATERAL jsonb_to_recordset(
    CASE
      WHEN jsonb_typeof(varieties.value->'purchase_units') = 'array'
        THEN varieties.value->'purchase_units'
      ELSE '[]'::jsonb
    END
  ) AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
  WHERE options.is_active = true
  ORDER BY varieties.ordinal, options.sort_order, lower(btrim(options.unit_name))
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Each product variety must have at least one active purchase unit';
  END IF;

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

  v_sort_order := 0;
  FOR v_variant_input IN
    SELECT varieties.value
    FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS varieties(value, ordinal)
    ORDER BY varieties.ordinal
  LOOP
    v_created_variant := public.admin_create_product_variant(
      v_product.id,
      v_variant_input->>'name_en',
      v_variant_input->>'name_hi',
      (v_variant_input->>'is_available')::boolean,
      COALESCE((v_variant_input->>'sort_order')::integer, v_sort_order),
      v_variant_input->'purchase_units'
    );

    IF COALESCE((v_variant_input->>'is_archived')::boolean, false) THEN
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
  v_default_unit text;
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

  SELECT btrim(options.unit_name), options.price
  INTO v_default_unit, v_default_price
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
  SET unit = v_default_unit,
      price = v_default_price,
      updated_at = now()
  WHERE id = p_product_id;

  RETURN v_variant;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_create_product_with_variants(text, text, text, jsonb, text, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product_with_variants(text, text, text, jsonb, text, boolean, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_convert_simple_product_to_first_variant(uuid, text, text, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_convert_simple_product_to_first_variant(uuid, text, text, boolean, integer, jsonb)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
