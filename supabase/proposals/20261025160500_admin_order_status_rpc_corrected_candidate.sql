BEGIN;

-- PROPOSAL ONLY: this is a corrected replacement candidate for
-- supabase/migrations/20261025160500_admin_order_status_rpc.sql, not an
-- additional migration. Do not apply this file if the original migration has
-- already been applied. First confirm authoritative migration history and
-- inspect live function/trigger state with the deployment operator. If the
-- original is unapplied, the approved deployment artifact must use this
-- corrected preflight in place of the original, never run both.
--
-- Deployment ordering: verify this migration's application state using the
-- deployment system's authoritative history before running it. The preflight
-- rejects an existing RPC; do not replay this migration.
-- This migration depends on the persistent-notifications migration having
-- installed the user_notifications table and order-status trigger. Its
-- application state is not assumed: the preflight fails closed if missing.
-- Run with a trusted migration owner, never service_role or an API role.
--
-- Order and buyer notification are atomic because this RPC updates the order
-- and the existing AFTER UPDATE trigger inserts the notification in the same
-- transaction. Any trigger/insert error propagates and rolls the update back.
-- Service-role updates without auth.uid() remain unsupported.
DO $preflight$
DECLARE
  v_column record;
  v_order_id_attnum smallint;
  v_order_status_attnum smallint;
  v_unique_order_id boolean;
  v_order_trigger oid;
  v_trigger_function oid;
  v_trigger_owner oid;
  v_trigger_type smallint;
  v_trigger_columns smallint[];
  v_trigger_definition text;
  v_notification_owner oid;
  v_trigger_security_definer boolean;
  v_trigger_config text[];
  v_trigger_function_source text;
  v_trigger_owner_bypasses_rls boolean;
  v_admin_users_owner oid;
  v_admin_users_force_rls boolean;
  v_trigger_enabled char;
  v_migration_role_bypasses_rls boolean;
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'Apply the order-status RPC migration with a trusted database migration role';
  END IF;

  IF to_regclass('public.orders') IS NULL
     OR to_regclass('public.admin_users') IS NULL
     OR to_regclass('public.user_notifications') IS NULL THEN
    RAISE EXCEPTION 'Expected public.orders, public.admin_users, and public.user_notifications to exist';
  END IF;

  IF NOT has_table_privilege(current_user, 'public.orders', 'SELECT')
     OR NOT has_table_privilege(current_user, 'public.orders', 'UPDATE')
     OR NOT has_table_privilege(current_user, 'public.admin_users', 'SELECT')
     OR NOT has_table_privilege(current_user, 'public.user_notifications', 'SELECT') THEN
    RAISE EXCEPTION 'The migration role must be able to inspect orders, admin membership, and notification objects';
  END IF;

  IF has_column_privilege('anon', 'public.orders', 'order_status', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.orders', 'order_status', 'UPDATE') THEN
    RAISE EXCEPTION 'Client roles must not update orders.order_status directly; use admin_update_order_status';
  END IF;

  SELECT roles.rolsuper OR roles.rolbypassrls
  INTO v_migration_role_bypasses_rls
  FROM pg_catalog.pg_roles AS roles
  WHERE roles.rolname = current_user;

  IF NOT coalesce(v_migration_role_bypasses_rls, false)
     AND EXISTS (
       SELECT 1
       FROM pg_catalog.pg_class AS tables
       WHERE tables.oid IN (
         'public.orders'::regclass,
         'public.admin_users'::regclass
       )
         AND (
           tables.relowner <> (
             SELECT roles.oid
             FROM pg_catalog.pg_roles AS roles
             WHERE roles.rolname = current_user
           )
           OR tables.relforcerowsecurity
         )
     ) THEN
    RAISE EXCEPTION 'The SECURITY DEFINER RPC owner must bypass RLS or own orders and admin_users without FORCE ROW LEVEL SECURITY';
  END IF;

  IF to_regprocedure('public.admin_update_order_status(uuid,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'public.admin_update_order_status(uuid, text) already exists; inspect its owner, definition, and grants';
  END IF;

  FOR v_column IN
    SELECT required.table_name, required.column_name, required.udt_name
    FROM (VALUES
      ('orders', 'id', 'uuid'),
      ('orders', 'buyer_id', 'uuid'),
      ('orders', 'order_status', 'text'),
      ('admin_users', 'user_id', 'uuid'),
      ('user_notifications', 'recipient_id', 'uuid'),
      ('user_notifications', 'notification_type', 'text'),
      ('user_notifications', 'related_order_id', 'uuid'),
      ('user_notifications', 'payload', 'jsonb')
    ) AS required(table_name, column_name, udt_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = v_column.table_name
        AND column_name = v_column.column_name
        AND udt_name = v_column.udt_name
    ) THEN
      RAISE EXCEPTION 'Required column public.%.% with type % is missing or has a different type',
        v_column.table_name, v_column.column_name, v_column.udt_name;
    END IF;
  END LOOP;

  SELECT attribute.attnum
  INTO v_order_id_attnum
  FROM pg_catalog.pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.orders'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;

  SELECT attribute.attnum
  INTO v_order_status_attnum
  FROM pg_catalog.pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.orders'::regclass
    AND attribute.attname = 'order_status'
    AND NOT attribute.attisdropped;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index AS indexes
    WHERE indexes.indrelid = 'public.orders'::regclass
      AND indexes.indisunique
      AND indexes.indisvalid
      AND indexes.indpred IS NULL
      AND indexes.indnkeyatts = 1
      AND indexes.indnatts = 1
      AND indexes.indkey[0] = v_order_id_attnum
  )
  INTO v_unique_order_id;

  IF NOT coalesce(v_unique_order_id, false) THEN
    RAISE EXCEPTION 'public.orders.id must have a valid, non-partial unique index to lock exactly one order';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS notification_fk
    JOIN pg_catalog.pg_attribute AS notification_id
      ON notification_id.attrelid = notification_fk.conrelid
     AND notification_id.attname = 'related_order_id'
     AND NOT notification_id.attisdropped
    JOIN pg_catalog.pg_attribute AS order_id
      ON order_id.attrelid = notification_fk.confrelid
     AND order_id.attname = 'id'
     AND NOT order_id.attisdropped
    WHERE notification_fk.conrelid = 'public.user_notifications'::regclass
      AND notification_fk.confrelid = 'public.orders'::regclass
      AND notification_fk.contype = 'f'
      AND notification_fk.conkey = ARRAY[notification_id.attnum]::smallint[]
      AND notification_fk.confkey = ARRAY[order_id.attnum]::smallint[]
  ) THEN
    RAISE EXCEPTION 'Expected user_notifications.related_order_id to reference public.orders.id';
  END IF;

  SELECT
    triggers.oid,
    triggers.tgfoid,
    procedures.proowner,
    procedures.prosecdef,
    procedures.proconfig,
    procedures.prosrc,
    notification_table.relowner,
    triggers.tgtype,
    triggers.tgattr::smallint[],
    pg_catalog.pg_get_triggerdef(triggers.oid),
    triggers.tgenabled
  INTO
    v_order_trigger,
    v_trigger_function,
    v_trigger_owner,
    v_trigger_security_definer,
    v_trigger_config,
    v_trigger_function_source,
    v_notification_owner,
    v_trigger_type,
    v_trigger_columns,
    v_trigger_definition,
    v_trigger_enabled
  FROM pg_catalog.pg_trigger AS triggers
  JOIN pg_catalog.pg_proc AS procedures
    ON procedures.oid = triggers.tgfoid
  JOIN pg_catalog.pg_class AS notification_table
    ON notification_table.oid = 'public.user_notifications'::regclass
  WHERE triggers.tgrelid = 'public.orders'::regclass
    AND triggers.tgname = 'orders_notify_buyer_on_status_change'
    AND NOT triggers.tgisinternal
    AND triggers.tgenabled IN ('O', 'A');

  IF v_order_trigger IS NULL THEN
    RAISE EXCEPTION 'Expected enabled orders_notify_buyer_on_status_change trigger; apply and verify the notification migration first';
  END IF;

  SELECT roles.rolsuper OR roles.rolbypassrls
  INTO v_trigger_owner_bypasses_rls
  FROM pg_catalog.pg_roles AS roles
  WHERE roles.oid = v_trigger_owner;

  SELECT relation.relowner, relation.relforcerowsecurity
  INTO v_admin_users_owner, v_admin_users_force_rls
  FROM pg_catalog.pg_class AS relation
  WHERE relation.oid = 'public.admin_users'::regclass;

  IF NOT coalesce(v_trigger_security_definer, false)
     OR NOT coalesce(v_trigger_config @> ARRAY['search_path=public, pg_temp'], false)
     OR v_trigger_owner <> v_notification_owner
     OR NOT has_table_privilege(v_trigger_owner, 'public.user_notifications', 'INSERT')
     OR NOT has_table_privilege(v_trigger_owner, 'public.admin_users', 'SELECT')
     OR (
       NOT coalesce(v_trigger_owner_bypasses_rls, false)
       AND (
         v_admin_users_owner <> v_trigger_owner
         OR coalesce(v_admin_users_force_rls, false)
       )
     )
     OR (
       EXISTS (
         SELECT 1
         FROM pg_catalog.pg_class AS notification_table
         WHERE notification_table.oid = 'public.user_notifications'::regclass
           AND notification_table.relforcerowsecurity
       )
       AND NOT EXISTS (
         SELECT 1
         FROM pg_catalog.pg_roles AS trigger_owner
         WHERE trigger_owner.oid = v_trigger_owner
           AND (trigger_owner.rolsuper OR trigger_owner.rolbypassrls)
       )
     )
     OR v_trigger_function <> to_regprocedure('public.record_order_status_notification()')
     OR v_trigger_type <> 17
     OR cardinality(v_trigger_columns) <> 1
     OR array_position(v_trigger_columns, v_order_status_attnum) IS NULL
     OR v_trigger_enabled NOT IN ('O', 'A')
     OR coalesce(substring(
       regexp_replace(lower(coalesce(v_trigger_definition, '')), '[[:space:]()]', '', 'g')
       FROM 'when(.*)executefunction'
     ), '') <> 'old.order_statusisdistinctfromnew.order_statusandold.buyer_idisnotnullandnotnew.buyer_idisdistinctfromold.buyer_id'
     OR regexp_replace(lower(coalesce(v_trigger_function_source, '')), '[[:space:]]+', ' ', 'g')
       <> regexp_replace(lower($expected_function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) OR OLD.buyer_id IS NULL OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.user_notifications (
    recipient_id,
    notification_type,
    related_order_id,
    payload
  )
  VALUES (
    OLD.buyer_id,
    'order_status_changed',
    NEW.id,
    jsonb_build_object('status', NEW.order_status)
  );

  RETURN NEW;
END;
$expected_function$), '[[:space:]]+', ' ', 'g') THEN
    RAISE EXCEPTION 'The order notification trigger security contract differs from the reviewed notification migration';
  END IF;
END;
$preflight$;

CREATE FUNCTION public.admin_update_order_status(
  p_order_id uuid,
  p_status text
)
RETURNS TABLE (
  order_id uuid,
  order_status text,
  changed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_buyer_id uuid;
  v_current_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'An order ID is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_status IS NULL OR p_status NOT IN (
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

  SELECT orders.buyer_id, orders.order_status
  INTO v_buyer_id, v_current_status
  FROM public.orders AS orders
  WHERE orders.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Order has no buyer to notify'
      USING ERRCODE = '23502';
  END IF;

  IF v_current_status IS NULL OR v_current_status NOT IN (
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

  order_id := p_order_id;
  IF v_current_status = p_status THEN
    order_status := v_current_status;
    changed := false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_current_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'A terminal order status cannot be changed'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders AS orders
  SET order_status = p_status
  WHERE orders.id = p_order_id
  RETURNING orders.order_status INTO v_current_status;

  order_status := v_current_status;
  changed := true;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_order_status(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(uuid, text) TO authenticated;

COMMENT ON FUNCTION public.admin_update_order_status(uuid, text) IS
  'Authenticated-admin-only order status mutation. Buyer notification is inserted transactionally by orders_notify_buyer_on_status_change; service-role updates without auth.uid() are unsupported.';

COMMIT;
