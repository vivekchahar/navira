BEGIN;

DO $preflight$
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'Apply the delivery-coordinate migration with a trusted database migration role';
  END IF;

  IF to_regclass('public.buyer_addresses') IS NULL
     OR to_regclass('public.orders') IS NULL
     OR to_regprocedure('public.create_order(jsonb, uuid, text, text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'Expected public.buyer_addresses, public.orders, and public.create_order(jsonb, uuid, text, text, uuid)';
  END IF;
END;
$preflight$;

ALTER TABLE public.buyer_addresses
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'buyer_addresses_latitude_range_check'
      AND conrelid = 'public.buyer_addresses'::regclass
  ) THEN
    ALTER TABLE public.buyer_addresses
      ADD CONSTRAINT buyer_addresses_latitude_range_check
      CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'buyer_addresses_longitude_range_check'
      AND conrelid = 'public.buyer_addresses'::regclass
  ) THEN
    ALTER TABLE public.buyer_addresses
      ADD CONSTRAINT buyer_addresses_longitude_range_check
      CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_latitude_range_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_latitude_range_check
      CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_longitude_range_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_longitude_range_check
      CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
  END IF;
END;
$constraints$;

DO $function_update$
DECLARE
  v_function_definition text;
  v_columns_match_count integer;
  v_values_match_count integer;
BEGIN
  v_function_definition := pg_get_functiondef(
    'public.create_order(jsonb, uuid, text, text, uuid)'::regprocedure
  );

  SELECT count(*) INTO v_columns_match_count
  FROM regexp_matches(v_function_definition, 'address_pin_code,[[:space:]]+idempotency_key', 'g');
  SELECT count(*) INTO v_values_match_count
  FROM regexp_matches(v_function_definition, 'v_address\.pincode,[[:space:]]+p_idempotency_key', 'g');

  IF v_columns_match_count <> 1 OR v_values_match_count <> 1 THEN
    RAISE EXCEPTION 'Could not identify the expected address snapshot columns in public.create_order';
  END IF;

  v_function_definition := regexp_replace(
    v_function_definition,
    'address_pin_code,[[:space:]]+idempotency_key',
    'address_pin_code, latitude, longitude, idempotency_key'
  );
  v_function_definition := regexp_replace(
    v_function_definition,
    'v_address\.pincode,[[:space:]]+p_idempotency_key',
    'v_address.pincode, v_address.latitude, v_address.longitude, p_idempotency_key'
  );

  EXECUTE v_function_definition;
END;
$function_update$;

DO $snapshot_guard_update$
DECLARE
  v_function_definition text;
  v_marker_count integer;
BEGIN
  IF to_regprocedure('public.prevent_order_snapshot_changes()') IS NULL THEN
    RAISE EXCEPTION 'Expected public.prevent_order_snapshot_changes() to protect order snapshots';
  END IF;

  v_function_definition := pg_get_functiondef(
    'public.prevent_order_snapshot_changes()'::regprocedure
  );
  SELECT count(*) INTO v_marker_count
  FROM regexp_matches(
    v_function_definition,
    'new\.address_pin_code[[:space:]]+is distinct from[[:space:]]+old\.address_pin_code',
    'gi'
  );

  IF v_marker_count <> 1 THEN
    RAISE EXCEPTION 'Could not identify the address snapshot comparison in public.prevent_order_snapshot_changes';
  END IF;

  v_function_definition := regexp_replace(
    v_function_definition,
    'new\.address_pin_code[[:space:]]+is distinct from[[:space:]]+old\.address_pin_code',
    'new.address_pin_code IS DISTINCT FROM old.address_pin_code OR new.latitude IS DISTINCT FROM old.latitude OR new.longitude IS DISTINCT FROM old.longitude',
    'gi'
  );

  EXECUTE v_function_definition;
END;
$snapshot_guard_update$;

NOTIFY pgrst, 'reload schema';

COMMIT;
