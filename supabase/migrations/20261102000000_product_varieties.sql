BEGIN;

DO $$
BEGIN
  IF to_regclass('public.products') IS NULL
     OR to_regclass('public.product_purchase_units') IS NULL
     OR to_regclass('public.product_variants') IS NULL
     OR to_regclass('public.order_items') IS NULL
     OR to_regclass('public.orders') IS NULL
     OR to_regclass('public.buyer_addresses') IS NULL
     OR to_regclass('public.order_settings') IS NULL
     OR to_regclass('public.admin_users') IS NULL THEN
    RAISE EXCEPTION 'Required Navira tables are missing; verify the production schema before applying this migration';
  END IF;
END;
$$;

ALTER TABLE public.product_purchase_units
  ADD COLUMN IF NOT EXISTS variant_id uuid NULL;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS variant_id uuid NULL,
  ADD COLUMN IF NOT EXISTS variant_name text NULL,
  ADD COLUMN IF NOT EXISTS purchase_unit_id uuid NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'name_en'
      AND is_nullable = 'NO'
      AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'public.product_variants.name_en must exist as TEXT NOT NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'product_variants'
      AND column_name = 'name_hi'
      AND is_nullable = 'NO'
      AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'public.product_variants.name_hi must exist as TEXT NOT NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS indexes
    WHERE indexes.indrelid = 'public.product_variants'::regclass
      AND indexes.indisunique
    AND indexes.indisvalid
    AND indexes.indpred IS NULL
    AND indexes.indexprs IS NULL
    AND pg_get_indexdef(indexes.indexrelid) ~ '\(id, product_id\)$'
  ) THEN
    IF to_regclass('public.product_variants_id_product_id_idx') IS NOT NULL THEN
    RAISE EXCEPTION 'Index product_variants_id_product_id_idx exists with an incompatible definition';
    END IF;

    CREATE UNIQUE INDEX product_variants_id_product_id_idx
    ON public.product_variants (id, product_id);
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint AS constraint_row
    JOIN pg_class AS table_row
      ON table_row.oid = constraint_row.conrelid
    JOIN pg_namespace AS table_schema
      ON table_schema.oid = table_row.relnamespace
    WHERE table_schema.nspname = 'public'
      AND table_row.relname = 'product_purchase_units'
      AND constraint_row.conname = 'product_purchase_units_variant_product_fkey'
      AND constraint_row.contype = 'f'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS constraint_row
    JOIN pg_class AS table_row
      ON table_row.oid = constraint_row.conrelid
    JOIN pg_namespace AS table_schema
      ON table_schema.oid = table_row.relnamespace
    JOIN pg_attribute AS variant_column
      ON variant_column.attrelid = table_row.oid
     AND variant_column.attname = 'variant_id'
    JOIN pg_attribute AS product_column
      ON product_column.attrelid = table_row.oid
     AND product_column.attname = 'product_id'
    JOIN pg_attribute AS referenced_id
      ON referenced_id.attrelid = constraint_row.confrelid
     AND referenced_id.attname = 'id'
    JOIN pg_attribute AS referenced_product_id
      ON referenced_product_id.attrelid = constraint_row.confrelid
     AND referenced_product_id.attname = 'product_id'
    WHERE table_schema.nspname = 'public'
      AND table_row.relname = 'product_purchase_units'
      AND constraint_row.conname = 'product_purchase_units_variant_product_fkey'
      AND constraint_row.contype = 'f'
      AND constraint_row.conkey = ARRAY[variant_column.attnum, product_column.attnum]::smallint[]
      AND constraint_row.confrelid = 'public.product_variants'::regclass
      AND constraint_row.confkey = ARRAY[referenced_id.attnum, referenced_product_id.attnum]::smallint[]
      AND constraint_row.confdeltype = 'c'
  ) THEN
    RAISE EXCEPTION 'Existing product_purchase_units_variant_product_fkey must map (variant_id, product_id) to product_variants(id, product_id) with ON DELETE CASCADE';
  END IF;
END;
$$;

ALTER TABLE public.product_purchase_units
  DROP CONSTRAINT IF EXISTS product_purchase_units_variant_id_fkey,
  DROP CONSTRAINT IF EXISTS product_purchase_units_variant_product_fkey,
  DROP CONSTRAINT IF EXISTS product_purchase_units_variant_product_fk;

ALTER TABLE public.product_purchase_units
  ADD CONSTRAINT product_purchase_units_variant_product_fkey
  FOREIGN KEY (variant_id, product_id)
  REFERENCES public.product_variants(id, product_id)
  ON DELETE CASCADE
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE public.order_items
  DROP CONSTRAINT IF EXISTS order_items_variant_fk,
  DROP CONSTRAINT IF EXISTS order_items_variant_id_fkey,
  DROP CONSTRAINT IF EXISTS order_items_purchase_unit_id_fkey;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_variant_id_fkey
  FOREIGN KEY (variant_id)
  REFERENCES public.product_variants(id)
  ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_purchase_unit_id_fkey
  FOREIGN KEY (purchase_unit_id)
  REFERENCES public.product_purchase_units(id)
  ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;

-- Prevent duplicate variety names within the same product.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.product_variants
    GROUP BY product_id, lower(btrim(name_en))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate English variety names exist within a product. Resolve them before migration.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_variants
    GROUP BY product_id, lower(btrim(name_hi))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate Hindi variety names exist within a product. Resolve them before migration.';
  END IF;
END;
$$;

-- Validate existing variety-name indexes before accepting their names.
DO $$
DECLARE
  v_index_name text;
  v_expected_definition text;
  v_actual_definition text;
  v_relkind "char";
  v_is_valid boolean;
  v_is_ready boolean;
BEGIN
  FOR v_index_name, v_expected_definition IN
    SELECT *
    FROM (VALUES
      (
        'product_variants_product_name_en_unique',
        'CREATE UNIQUE INDEX product_variants_product_name_en_unique ON public.product_variants USING btree (product_id, lower(btrim(name_en)))'
      ),
      (
        'product_variants_product_name_hi_unique',
        'CREATE UNIQUE INDEX product_variants_product_name_hi_unique ON public.product_variants USING btree (product_id, lower(btrim(name_hi)))'
      )
    ) AS expected(index_name, definition)
  LOOP
    SELECT
      relation.relkind,
      pg_get_indexdef(relation.oid),
      index_data.indisvalid,
      index_data.indisready
    INTO
      v_relkind,
      v_actual_definition,
      v_is_valid,
      v_is_ready
    FROM pg_class AS relation
    JOIN pg_namespace AS schema_row
      ON schema_row.oid = relation.relnamespace
    LEFT JOIN pg_index AS index_data
      ON index_data.indexrelid = relation.oid
    WHERE schema_row.nspname = 'public'
      AND relation.relname = v_index_name;

    IF FOUND THEN
      IF v_relkind <> 'i' THEN
        RAISE EXCEPTION 'Relation % exists but is not an index', v_index_name;
      END IF;

      IF v_actual_definition IS DISTINCT FROM v_expected_definition THEN
        RAISE EXCEPTION 'Index % exists with an unexpected definition', v_index_name;
      END IF;

      IF v_is_valid IS DISTINCT FROM true
         OR v_is_ready IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Index % exists but is invalid or not ready', v_index_name;
      END IF;
    END IF;
  END LOOP;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_name_en_unique
ON public.product_variants (product_id, lower(btrim(name_en)));

CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_name_hi_unique
ON public.product_variants (product_id, lower(btrim(name_hi)));
CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.variant_id IS DISTINCT FROM OLD.variant_id
     OR NEW.variant_name IS DISTINCT FROM OLD.variant_name
     OR NEW.purchase_unit_id IS DISTINCT FROM OLD.purchase_unit_id
     OR NEW.product_name IS DISTINCT FROM OLD.product_name
     OR NEW.product_unit IS DISTINCT FROM OLD.product_unit
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price IS DISTINCT FROM OLD.unit_price THEN
    RAISE EXCEPTION 'Order item snapshot data is immutable after creation';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS order_item_snapshot_guard ON public.order_items;
DROP TRIGGER IF EXISTS order_items_prevent_snapshot_changes ON public.order_items;

CREATE TRIGGER order_items_prevent_snapshot_changes
BEFORE UPDATE ON public.order_items
FOR EACH ROW
WHEN (OLD.order_id IS NOT NULL)
EXECUTE FUNCTION public.prevent_order_item_snapshot_changes();

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_variants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_variants TO anon, authenticated;

DROP POLICY IF EXISTS "buyers_can_read_visible_variants" ON public.product_variants;
DROP POLICY IF EXISTS "admins_can_read_all_variants" ON public.product_variants;
DROP POLICY IF EXISTS "admins_can_create_variants" ON public.product_variants;
DROP POLICY IF EXISTS "admins_can_update_variants" ON public.product_variants;

CREATE POLICY "buyers_can_read_visible_variants"
ON public.product_variants
FOR SELECT
TO anon, authenticated
USING (
  public.product_variants.is_archived = false
  AND public.product_variants.is_available = true
  AND EXISTS (
    SELECT 1
    FROM public.products AS parent
    WHERE parent.id = public.product_variants.product_id
      AND parent.is_available = true
      AND parent.is_archived = false
  )
);

CREATE POLICY "admins_can_read_all_variants"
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

DROP POLICY IF EXISTS "Buyers can read active purchase units for available products"
  ON public.product_purchase_units;

CREATE POLICY "Buyers can read active purchase units for available products"
  ON public.product_purchase_units
  FOR SELECT
  TO anon, authenticated
  USING (
    public.product_purchase_units.is_active = true
    AND EXISTS (
      SELECT 1
      FROM public.products AS parent
      WHERE parent.id = public.product_purchase_units.product_id
        AND parent.is_available = true
        AND parent.is_archived = false
        AND (
          public.product_purchase_units.variant_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.product_variants AS variants
            WHERE variants.id = public.product_purchase_units.variant_id
              AND variants.product_id = parent.id
              AND variants.is_available = true
              AND variants.is_archived = false
          )
        )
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
    RAISE EXCEPTION 'Variant purchase units must be passed as a JSON array';
  END IF;
  IF jsonb_array_length(p_units) = 0 THEN
    RAISE EXCEPTION 'At least one purchase unit is required for each variant';
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE public.products.id = p_product_id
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

  IF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS units
    WHERE units.product_id = p_product_id
      AND units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Parent-level and variant-level purchase units cannot be mixed for the same product';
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
  )
  OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    GROUP BY lower(btrim(options.unit_name))
    HAVING count(*) > 1
  )
  OR NOT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.is_active = true
  ) THEN
    RAISE EXCEPTION 'Variant purchase units must be unique, valid, and include at least one active option';
  END IF;

  INSERT INTO public.product_variants (
    product_id, name_en, name_hi, is_available, is_archived, sort_order
  )
  VALUES (
    p_product_id, btrim(p_name_en), btrim(p_name_hi), p_is_available, false, p_sort_order
  )
  RETURNING * INTO v_variant;

  INSERT INTO public.product_purchase_units (
    product_id, variant_id, unit_name, price, is_active, sort_order, created_at, updated_at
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
    AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
  ORDER BY options.sort_order, lower(btrim(options.unit_name));

  RETURN v_variant;
END;
$function$;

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
    )
    OR EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_units)
        AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
      GROUP BY lower(btrim(options.unit_name))
      HAVING count(*) > 1
    )
    OR NOT EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_units)
        AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
      WHERE options.is_active = true
    ) THEN
      RAISE EXCEPTION 'Variant purchase units must be unique, valid, and include at least one active option';
    END IF;

    UPDATE public.product_purchase_units
    SET is_active = false,
        updated_at = now()
    WHERE public.product_purchase_units.product_id = v_product_id
      AND public.product_purchase_units.variant_id = p_variant_id;

    INSERT INTO public.product_purchase_units (
      product_id, variant_id, unit_name, price, is_active, sort_order, created_at, updated_at
    )
    SELECT
      v_product_id,
      p_variant_id,
      btrim(options.unit_name),
      options.price,
      options.is_active,
      options.sort_order,
      now(),
      now()
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    ORDER BY options.sort_order, lower(btrim(options.unit_name));
  END IF;

  UPDATE public.product_variants
  SET name_en = COALESCE(NULLIF(btrim(p_name_en), ''), name_en),
      name_hi = COALESCE(NULLIF(btrim(p_name_hi), ''), name_hi),
      is_available = COALESCE(p_is_available, is_available),
      is_archived = COALESCE(p_is_archived, is_archived),
      sort_order = COALESCE(p_sort_order, sort_order),
      updated_at = now()
  WHERE public.product_variants.id = p_variant_id
    AND public.product_variants.product_id = v_product_id
  RETURNING * INTO v_variant;

  RETURN v_variant;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_archive_product_variant(p_variant_id uuid)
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
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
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
  WHERE public.product_variants.id = p_variant_id
    AND public.product_variants.product_id = v_product_id
  RETURNING * INTO v_variant;

  RETURN v_variant;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_restore_product_variant(p_variant_id uuid)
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
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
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
  WHERE public.product_variants.id = p_variant_id
    AND public.product_variants.product_id = v_product_id
  RETURNING * INTO v_variant;

  RETURN v_variant;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_restore_product(p_product_id uuid)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product public.products;
  v_has_variants boolean;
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

  SELECT EXISTS (
    SELECT 1
    FROM public.product_variants AS variants
    WHERE variants.product_id = p_product_id
  ) INTO v_has_variants;

  IF NOT v_has_variants THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.product_purchase_units AS units
      WHERE units.product_id = p_product_id
        AND units.variant_id IS NULL
        AND units.is_active = true
        AND units.price > 0
        AND NULLIF(btrim(units.unit_name), '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Simple product must have an active valid parent-level purchase unit before it can be restored';
    END IF;
  ELSIF EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS parent_units
    WHERE parent_units.product_id = p_product_id
      AND parent_units.variant_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Parent-level and variant-level purchase units cannot be mixed for the same product';
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.product_variants AS variants
    JOIN public.product_purchase_units AS units
      ON units.product_id = variants.product_id
     AND units.variant_id = variants.id
    WHERE variants.product_id = p_product_id
      AND variants.is_available = true
      AND variants.is_archived = false
      AND units.is_active = true
      AND units.price > 0
      AND NULLIF(btrim(units.unit_name), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Product must have an available, non-archived variant with an active valid purchase unit before it can be restored';
  END IF;

  UPDATE public.products
  SET is_archived = false,
      updated_at = now()
  WHERE public.products.id = p_product_id
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_product_purchase_units(
  p_product_id uuid,
  p_units jsonb
)
RETURNS SETOF public.product_purchase_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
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
$function$;

CREATE OR REPLACE FUNCTION public.create_order(
  p_items jsonb,
  p_delivery_address_id uuid,
  p_delivery_window text,
  p_payment_method text,
  p_idempotency_key uuid
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_existing_order public.orders;
  v_order public.orders;
  v_address public.buyer_addresses;
  v_settings public.order_settings;
  v_subtotal numeric(12, 2);
  v_delivery_charge numeric(12, 2);
  v_handling_charge numeric(12, 2);
  v_requested_count integer;
  v_inserted_count integer;
  v_product_id uuid;
  v_variant_id uuid;
  v_purchase_unit_id uuid;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'An idempotency key is required';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Order items must be passed as a JSON array';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one order item is required';
  END IF;
  IF p_delivery_window IS NULL OR p_delivery_window NOT IN ('morning', 'later') THEN
    RAISE EXCEPTION 'Invalid delivery window';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT orders.*
  INTO v_existing_order
  FROM public.orders AS orders
  WHERE orders.buyer_id = v_buyer_id
    AND orders.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_order;
  END IF;

  SELECT addresses.*
  INTO v_address
  FROM public.buyer_addresses AS addresses
  WHERE addresses.id = p_delivery_address_id
    AND addresses.user_id = v_buyer_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery address is not owned by the current buyer';
  END IF;

  v_requested_count := jsonb_array_length(p_items);

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE requested.product_id IS NULL
       OR requested.purchase_unit_id IS NULL
       OR requested.quantity IS NULL
       OR requested.quantity <= 0
       OR requested.quantity > 10000
       OR requested.quantity <> round(requested.quantity, 3)
  ) THEN
    RAISE EXCEPTION 'Each item needs a valid product, purchase unit, and quantity';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    GROUP BY requested.product_id, requested.variant_id, requested.purchase_unit_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate product, variant, and purchase-unit lines are not allowed';
  END IF;

  FOR v_product_id IN
    SELECT DISTINCT requested.product_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    ORDER BY requested.product_id
  LOOP
    PERFORM products.id
    FROM public.products AS products
    WHERE products.id = v_product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested product was not found';
    END IF;
  END LOOP;

  FOR v_variant_id IN
    SELECT DISTINCT requested.variant_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE requested.variant_id IS NOT NULL
    ORDER BY requested.variant_id
  LOOP
    PERFORM variants.id
    FROM public.product_variants AS variants
    WHERE variants.id = v_variant_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested variant was not found';
    END IF;
  END LOOP;

  FOR v_purchase_unit_id IN
    SELECT DISTINCT requested.purchase_unit_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    ORDER BY requested.purchase_unit_id
  LOOP
    PERFORM units.id
    FROM public.product_purchase_units AS units
    WHERE units.id = v_purchase_unit_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested purchase unit was not found';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.products AS products
      JOIN public.product_purchase_units AS units
        ON units.id = requested.purchase_unit_id
       AND units.product_id = requested.product_id
      LEFT JOIN public.product_variants AS variants
        ON variants.id = requested.variant_id
       AND variants.product_id = requested.product_id
      WHERE products.id = requested.product_id
        AND products.is_available = true
        AND products.is_archived = false
        AND units.is_active = true
        AND units.price > 0
        AND units.price <= 10000000
        AND units.price = round(units.price, 2)
        AND length(btrim(units.unit_name)) BETWEEN 1 AND 40
        AND (
          (
            requested.variant_id IS NULL
            AND units.variant_id IS NULL
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_variants AS any_variants
              WHERE any_variants.product_id = requested.product_id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_purchase_units AS variant_units
              WHERE variant_units.product_id = requested.product_id
                AND variant_units.variant_id IS NOT NULL
            )
          )
          OR
          (
            requested.variant_id IS NOT NULL
            AND variants.id IS NOT NULL
            AND variants.is_available = true
            AND variants.is_archived = false
            AND units.variant_id = requested.variant_id
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_purchase_units AS parent_units
              WHERE parent_units.product_id = requested.product_id
                AND parent_units.variant_id IS NULL
            )
          )
        )
        AND (
          lower(btrim(units.unit_name)) IN ('kg', 'kilogram', 'kilograms')
          OR requested.quantity = trunc(requested.quantity)
        )
    )
  ) THEN
    RAISE EXCEPTION 'One or more requested lines contain an invalid product, variant, or purchase-unit combination';
  END IF;

  SELECT round(sum(requested.quantity * units.price), 2)
  INTO v_subtotal
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id
   AND units.product_id = requested.product_id;

  SELECT settings.*
  INTO v_settings
  FROM public.order_settings AS settings
  WHERE settings.id = true
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order charge configuration is missing';
  END IF;

  v_delivery_charge := CASE WHEN v_subtotal > 0 THEN v_settings.delivery_charge ELSE 0 END;
  v_handling_charge := CASE WHEN v_subtotal > 0 THEN v_settings.handling_charge ELSE 0 END;

  INSERT INTO public.orders (
    buyer_id,
    delivery_address_id,
    order_status,
    payment_status,
    delivery_window,
    payment_method,
    subtotal,
    delivery_charge,
    handling_charge,
    total,
    address_label,
    recipient_name,
    recipient_phone,
    address_line_1,
    address_line_2,
    address_area,
    address_city,
    address_state,
    address_pin_code,
    idempotency_key
  )
  VALUES (
    v_buyer_id,
    v_address.id,
    'pending',
    CASE WHEN p_payment_method = 'cod' THEN 'not_required' ELSE 'unpaid' END,
    p_delivery_window,
    p_payment_method,
    v_subtotal,
    v_delivery_charge,
    v_handling_charge,
    v_subtotal + v_delivery_charge + v_handling_charge,
    v_address.label,
    v_address.recipient_name,
    v_address.phone,
    v_address.address_line1,
    v_address.address_line2,
    v_address.area,
    v_address.city,
    v_address.state,
    v_address.pincode,
    p_idempotency_key
  )
  RETURNING * INTO v_order;

  INSERT INTO public.order_items (
    order_id,
    product_id,
    variant_id,
    purchase_unit_id,
    product_name,
    variant_name,
    product_unit,
    quantity,
    unit_price
  )
  SELECT
    v_order.id,
    requested.product_id,
    requested.variant_id,
    requested.purchase_unit_id,
    COALESCE(products.name_en, products.name_hi),
    COALESCE(variants.name_en, variants.name_hi),
    units.unit_name,
    requested.quantity,
    units.price
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products
    ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id
   AND units.product_id = requested.product_id
  LEFT JOIN public.product_variants AS variants
    ON variants.id = requested.variant_id
   AND variants.product_id = requested.product_id
  ORDER BY requested.product_id, requested.variant_id NULLS FIRST, requested.purchase_unit_id;

  GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
  IF v_inserted_count <> v_requested_count THEN
    RAISE EXCEPTION 'Checkout line count changed during validation; no order was committed';
  END IF;

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    SELECT orders.*
    INTO v_existing_order
    FROM public.orders AS orders
    WHERE orders.buyer_id = v_buyer_id
      AND orders.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_order;
    END IF;
    RAISE;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product_variant(uuid, text, text, boolean, integer, jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_product_variant(uuid, text, text, boolean, boolean, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_product_variant(uuid, text, text, boolean, boolean, integer, jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_archive_product_variant(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_archive_product_variant(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_restore_product_variant(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_restore_product_variant(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_restore_product(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_restore_product(uuid)
  TO authenticated, postgres, service_role;

REVOKE ALL ON FUNCTION public.admin_save_product_purchase_units(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_product_purchase_units(uuid, jsonb)
  TO authenticated, postgres, service_role;

REVOKE ALL ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated, postgres, service_role;
GRANT EXECUTE ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid)
  TO authenticated, postgres, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
