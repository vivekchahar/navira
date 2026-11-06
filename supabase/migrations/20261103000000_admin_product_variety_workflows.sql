BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_product_creation_requests (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_payload jsonb NOT NULL,
  product_id uuid NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id),
  UNIQUE (product_id)
);

ALTER TABLE public.admin_product_creation_requests
  DROP CONSTRAINT IF EXISTS admin_product_creation_requests_product_id_fkey;
ALTER TABLE public.admin_product_creation_requests
  ADD CONSTRAINT admin_product_creation_requests_product_id_fkey
  FOREIGN KEY (product_id)
  REFERENCES public.products(id)
  ON DELETE CASCADE;

ALTER TABLE public.admin_product_creation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_product_creation_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_product_variant(
  p_variant_id uuid,
  p_name_en text DEFAULT NULL,
  p_name_hi text DEFAULT NULL,
  p_is_available boolean DEFAULT NULL,
  p_is_archived boolean DEFAULT NULL,
  p_sort_order integer DEFAULT NULL,
  p_units jsonb DEFAULT NULL
)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product_id uuid;
  v_variant public.product_variants;
  v_lock_id uuid;
  v_option record;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_variant_id IS NULL THEN
    RAISE EXCEPTION 'A variant ID is required';
  END IF;

  SELECT variants.product_id
  INTO v_product_id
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

  SELECT variants.*
  INTO v_variant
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

  IF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = v_product_id
      AND units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Parent-level and variant-level purchase units cannot be mixed for the same product';
  END IF;

  IF p_name_en IS NOT NULL
     AND (NULLIF(btrim(p_name_en), '') IS NULL OR length(btrim(p_name_en)) > 100) THEN
    RAISE EXCEPTION 'Variant English name must contain 1 to 100 characters';
  END IF;
  IF p_name_hi IS NOT NULL
     AND (NULLIF(btrim(p_name_hi), '') IS NULL OR length(btrim(p_name_hi)) > 100) THEN
    RAISE EXCEPTION 'Variant Hindi name must contain 1 to 100 characters';
  END IF;
  IF p_sort_order IS NOT NULL AND p_sort_order < 0 THEN
    RAISE EXCEPTION 'Variant sort order must be zero or greater';
  END IF;

  IF p_units IS NOT NULL THEN
    IF jsonb_typeof(p_units) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Variant purchase units must be passed as a JSON array';
    END IF;
    IF jsonb_array_length(p_units) = 0 THEN
      RAISE EXCEPTION 'At least one purchase unit is required for each variant';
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
                  OR (length(elements.value->>'sort_order') = 10
                      AND elements.value->>'sort_order' > '2147483647')
              ELSE false
            END
         OR (elements.value ? 'option_id'
             AND jsonb_typeof(elements.value->'option_id') NOT IN ('null', 'string'))
         OR (jsonb_typeof(elements.value->'option_id') = 'string'
             AND elements.value->>'option_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    ) THEN
      RAISE EXCEPTION 'Each purchase unit must have valid names, price, active status, sort order, and option ID';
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
      RAISE EXCEPTION 'Variant purchase units must be unique, valid, and include at least one active option';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_units)
        AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
      WHERE options.option_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM public.product_purchase_units AS units
          WHERE units.id = options.option_id
            AND units.product_id = v_product_id
            AND units.variant_id = p_variant_id
        )
    ) THEN
      RAISE EXCEPTION 'Purchase unit does not belong to this product and variety';
    END IF;

    UPDATE public.product_purchase_units AS units
    SET is_active = false,
        updated_at = now()
    WHERE units.product_id = v_product_id
      AND units.variant_id = p_variant_id
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_units)
          AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
        WHERE options.option_id = units.id
      );

    FOR v_option IN
      SELECT options.option_id, btrim(options.unit_name) AS unit_name,
             options.price, options.is_active, options.sort_order
      FROM jsonb_to_recordset(p_units)
        AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
      ORDER BY options.sort_order, lower(btrim(options.unit_name))
    LOOP
      IF v_option.option_id IS NULL THEN
        INSERT INTO public.product_purchase_units (
          product_id, variant_id, unit_name, price, is_active, sort_order, created_at, updated_at
        )
        VALUES (
          v_product_id, p_variant_id, v_option.unit_name, v_option.price,
          v_option.is_active, v_option.sort_order, now(), now()
        );
      ELSE
        UPDATE public.product_purchase_units
        SET unit_name = v_option.unit_name,
            price = v_option.price,
            is_active = v_option.is_active,
            sort_order = v_option.sort_order,
            updated_at = now()
        WHERE id = v_option.option_id
          AND product_id = v_product_id
          AND variant_id = p_variant_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Purchase unit does not belong to this product and variety';
        END IF;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.product_variants
  SET name_en = COALESCE(NULLIF(btrim(p_name_en), ''), name_en),
      name_hi = COALESCE(NULLIF(btrim(p_name_hi), ''), name_hi),
      is_available = COALESCE(p_is_available, is_available),
      is_archived = COALESCE(p_is_archived, is_archived),
      sort_order = COALESCE(p_sort_order, sort_order),
      updated_at = now()
  WHERE id = p_variant_id
    AND product_id = v_product_id
  RETURNING * INTO v_variant;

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

REVOKE ALL ON FUNCTION public.admin_update_product_variant(uuid, text, text, boolean, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_product_variant(uuid, text, text, boolean, boolean, integer, jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_create_product_with_variants(text, text, text, jsonb, text, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product_with_variants(text, text, text, jsonb, text, boolean, uuid)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
