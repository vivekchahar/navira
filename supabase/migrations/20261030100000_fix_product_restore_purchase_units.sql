BEGIN;

DO $$
DECLARE
  v_products regclass := to_regclass('public.products');
  v_admin_users regclass := to_regclass('public.admin_users');
  v_purchase_units regclass := to_regclass('public.product_purchase_units');
BEGIN
  IF v_products IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_class
       WHERE oid = v_products
         AND relkind IN ('r', 'p')
     ) THEN
    RAISE EXCEPTION
      'Expected public.products table before replacing public.admin_restore_product(uuid)';
  END IF;

  IF v_admin_users IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_class
       WHERE oid = v_admin_users
         AND relkind IN ('r', 'p')
     ) THEN
    RAISE EXCEPTION
      'Expected public.admin_users table before replacing public.admin_restore_product(uuid)';
  END IF;

  IF v_purchase_units IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_class
       WHERE oid = v_purchase_units
         AND relkind IN ('r', 'p')
     ) THEN
    RAISE EXCEPTION
      'Expected public.product_purchase_units table before replacing public.admin_restore_product(uuid)';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_admin_users
      AND attname = 'user_id'
      AND atttypid = 'uuid'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION
      'Expected public.admin_users.user_id uuid before replacing public.admin_restore_product(uuid)';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_products
      AND attname = 'id'
      AND atttypid = 'uuid'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_products
      AND attname = 'is_archived'
      AND atttypid = 'boolean'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_products
      AND attname = 'updated_at'
      AND atttypid = 'timestamp with time zone'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION
      'Expected public.products.id uuid, is_archived boolean, and updated_at timestamptz before replacing public.admin_restore_product(uuid)';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_purchase_units
      AND attname = 'product_id'
      AND atttypid = 'uuid'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_purchase_units
      AND attname = 'is_active'
      AND atttypid = 'boolean'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = v_purchase_units
      AND attname = 'price'
      AND atttypid = 'numeric'::regtype
      AND attnum > 0
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION
      'Expected public.product_purchase_units.product_id uuid, is_active boolean, and price numeric before replacing public.admin_restore_product(uuid)';
  END IF;

  IF to_regprocedure('public.admin_restore_product(uuid)') IS NULL THEN
    RAISE EXCEPTION
      'Expected existing function public.admin_restore_product(uuid); apply the archive-support migration first';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc
    WHERE oid = to_regprocedure('public.admin_restore_product(uuid)')
      AND prorettype = 'public.products'::regtype
  ) THEN
    RAISE EXCEPTION
      'Expected public.admin_restore_product(uuid) to return public.products';
  END IF;

  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION
      'Expected auth.uid() before replacing public.admin_restore_product(uuid)';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.admin_restore_product(
  p_product_id uuid
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS u
    WHERE u.product_id = p_product_id
      AND u.is_active = true
      AND u.price > 0
  ) THEN
    RAISE EXCEPTION
      'Product must have at least one active purchase unit with a positive price';
  END IF;

  UPDATE public.products
  SET is_archived = false,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$function$;

COMMIT;
