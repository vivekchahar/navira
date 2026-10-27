BEGIN;

-- This forward migration changes only the existing order status-validation
-- trigger function. Verify the deployment system's authoritative history
-- before running; do not infer application state from a database table name.
--
-- Dependency order:
-- 1. Existing orders/admin schema and transition trigger.
-- 2. 20261025154400_persistent_notifications.sql.
-- 3. 20261025160500_admin_order_status_rpc.sql.
-- 4. This migration, before enabling the new status policy in production.
--
-- The authenticated admin RPC remains the intended application write path.
-- Direct service_role updates without auth.uid() are not covered by the
-- notification trigger and must remain unsupported until a separately
-- reviewed trusted, transaction-safe write path is established.
DO $preflight$
DECLARE
  v_validator_oid oid;
  v_order_oid oid;
  v_status_attnum smallint;
  v_notification_trigger_count integer;
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'Apply the order status transition migration with a trusted migration role';
  END IF;

  v_order_oid := to_regclass('public.orders');
  v_validator_oid := to_regprocedure('public.validate_order_status_transition()');

  IF v_order_oid IS NULL OR v_validator_oid IS NULL THEN
    RAISE EXCEPTION 'Expected public.orders and public.validate_order_status_transition() to exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'order_status'
      AND udt_name = 'text'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'confirmed_at'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'cancelled_at'
  ) THEN
    RAISE EXCEPTION 'Expected orders.order_status text and confirmed_at/cancelled_at columns';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS procedures
    WHERE procedures.oid = v_validator_oid
      AND procedures.pronargs = 0
      AND procedures.prorettype = 'pg_catalog.trigger'::regtype
      AND procedures.prolang = (
        SELECT languages.oid
        FROM pg_catalog.pg_language AS languages
        WHERE languages.lanname = 'plpgsql'
      )
  ) THEN
    RAISE EXCEPTION 'validate_order_status_transition() must remain a zero-argument PL/pgSQL trigger function';
  END IF;

  SELECT attribute.attnum
  INTO v_status_attnum
  FROM pg_catalog.pg_attribute AS attribute
  WHERE attribute.attrelid = v_order_oid
    AND attribute.attname = 'order_status'
    AND NOT attribute.attisdropped;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_trigger AS triggers
    WHERE triggers.tgrelid = v_order_oid
      AND triggers.tgfoid = v_validator_oid
      AND NOT triggers.tgisinternal
      AND triggers.tgtype = 19
      AND triggers.tgenabled IN ('O', 'A')
      AND (
        cardinality(triggers.tgattr::smallint[]) = 0
        OR (
          cardinality(triggers.tgattr::smallint[]) = 1
          AND array_position(triggers.tgattr::smallint[], v_status_attnum) IS NOT NULL
        )
      )
  ) THEN
    RAISE EXCEPTION 'Expected an enabled BEFORE UPDATE row trigger for validate_order_status_transition() on orders';
  END IF;

  -- Verify the exact notification trigger is attached to orders and references
  -- order_status without comparing arrays whose lower bounds may differ.
  SELECT count(*)
  INTO v_notification_trigger_count
  FROM pg_catalog.pg_trigger AS triggers
  WHERE triggers.tgrelid = v_order_oid
    AND triggers.tgname = 'orders_notify_buyer_on_status_change'
    AND NOT triggers.tgisinternal
    AND triggers.tgtype = 17
    AND triggers.tgenabled IN ('O', 'A')
    AND cardinality(triggers.tgattr::smallint[]) = 1
    AND array_position(triggers.tgattr::smallint[], v_status_attnum) IS NOT NULL;

  IF v_notification_trigger_count <> 1
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_trigger AS triggers
       WHERE triggers.tgrelid = v_order_oid
         AND triggers.tgname = 'orders_notify_buyer_on_status_change'
         AND triggers.tgfoid = to_regprocedure('public.record_order_status_notification()')
         AND NOT triggers.tgisinternal
         AND triggers.tgtype = 17
         AND triggers.tgenabled IN ('O', 'A')
         AND cardinality(triggers.tgattr::smallint[]) = 1
         AND array_position(triggers.tgattr::smallint[], v_status_attnum) IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'Expected exactly one enabled row-level AFTER UPDATE notification trigger referencing orders.order_status';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.validate_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Order status validation only supports UPDATE'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.order_status IS NOT DISTINCT FROM OLD.order_status THEN
    RETURN NEW;
  END IF;

  IF OLD.order_status IS NULL OR OLD.order_status NOT IN (
    'pending',
    'confirmed',
    'preparing',
    'ready',
    'out_for_delivery',
    'delivered',
    'cancelled'
  ) THEN
    RAISE EXCEPTION 'Current order status is invalid'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.order_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'A terminal order status cannot be changed'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.order_status IS NULL OR NEW.order_status NOT IN (
    'pending',
    'confirmed',
    'preparing',
    'ready',
    'out_for_delivery',
    'delivered',
    'cancelled'
  ) THEN
    RAISE EXCEPTION 'Order status is invalid'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.order_status = 'confirmed' AND NEW.confirmed_at IS NULL THEN
    NEW.confirmed_at := now();
  END IF;

  IF NEW.order_status = 'cancelled' AND NEW.cancelled_at IS NULL THEN
    NEW.cancelled_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;
