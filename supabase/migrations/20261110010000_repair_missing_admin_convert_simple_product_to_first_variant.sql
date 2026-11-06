BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.products') IS NULL
     OR to_regclass('public.product_variants') IS NULL
     OR to_regclass('public.product_purchase_units') IS NULL
     OR to_regclass('public.admin_users') IS NULL
     OR to_regclass('public.order_items') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required Navira tables are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'unit'
      AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'price'
      AND data_type = 'numeric'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'is_archived'
      AND data_type = 'boolean'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'product_id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'name_en'
      AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'name_hi'
      AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'is_available'
      AND data_type = 'boolean'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'is_archived'
      AND data_type = 'boolean'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'sort_order'
      AND data_type = 'integer'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: product variant columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'product_id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'variant_id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'unit_name'
      AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'price'
      AND data_type = 'numeric'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'is_active'
      AND data_type = 'boolean'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'sort_order'
      AND data_type = 'integer'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_purchase_units'
      AND column_name = 'updated_at'
      AND data_type = 'timestamp with time zone'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: purchase-unit columns are incompatible';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'admin_users'
      AND column_name = 'user_id'
      AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: admin_users.user_id is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_items'
      AND column_name = 'variant_id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_items'
      AND column_name = 'purchase_unit_id'
      AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: order-item variety columns are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS constraints
    WHERE constraints.conrelid = 'public.product_purchase_units'::regclass
      AND constraints.conname = 'product_purchase_units_variant_product_fkey'
      AND constraints.contype = 'f'
      AND constraints.conkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.product_purchase_units'::regclass
           AND attname = 'variant_id'),
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.product_purchase_units'::regclass
           AND attname = 'product_id')
      ]::smallint[]
      AND constraints.confrelid = 'public.product_variants'::regclass
      AND constraints.confkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.product_variants'::regclass
           AND attname = 'id'),
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.product_variants'::regclass
           AND attname = 'product_id')
      ]::smallint[]
      AND constraints.confdeltype = 'c'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: composite purchase-unit foreign key is missing or incompatible';
  END IF;

  IF to_regprocedure(
       'public.admin_convert_simple_product_to_first_variant(uuid,text,text,boolean,integer,jsonb)'
     ) IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: target function already exists';
  END IF;
END;
$preflight$;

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
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_convert_simple_product_to_first_variant(
  uuid,
  text,
  text,
  boolean,
  integer,
  jsonb
) TO authenticated;

DO $postflight$
DECLARE
  v_function oid;
  v_config text[];
BEGIN
  v_function := to_regprocedure(
    'public.admin_convert_simple_product_to_first_variant(uuid,text,text,boolean,integer,jsonb)'
  );
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'Postflight failed: target function was not created';
  END IF;

  SELECT functions.proconfig
  INTO v_config
  FROM pg_proc AS functions
  WHERE functions.oid = v_function
    AND functions.prorettype = 'public.product_variants'::regtype
    AND functions.prosecdef
    AND pg_get_userbyid(functions.proowner) = 'postgres'
    AND functions.proargtypes = '2950 25 25 16 23 3802'::oidvector;

  IF NOT FOUND
     OR NOT coalesce(v_config @> ARRAY['search_path=pg_catalog, pg_temp'], false) THEN
    RAISE EXCEPTION 'Postflight failed: target function security, owner, signature, or search_path is invalid';
  END IF;

  IF NOT has_function_privilege('authenticated', v_function, 'EXECUTE')
     OR EXISTS (
       SELECT 1
       FROM pg_proc AS functions,
            aclexplode(COALESCE(
              functions.proacl,
              acldefault('f', functions.proowner)
            )) AS privileges
       WHERE functions.oid = v_function
         AND privileges.privilege_type = 'EXECUTE'
         AND (
           privileges.grantee = 0
           OR privileges.grantee = 'anon'::regrole
         )
     ) THEN
    RAISE EXCEPTION 'Postflight failed: target function execution privileges are invalid';
  END IF;
END;
$postflight$;

NOTIFY pgrst, 'reload schema';

COMMIT;
