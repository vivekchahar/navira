BEGIN;

-- Deployment ordering: the operator must verify this migration's application
-- state using the deployment system's authoritative history before running it.
-- This migration intentionally fails if its objects already exist; do not replay it.
-- Rollback guidance (manual and intentionally not part of this forward migration):
-- remove the notification triggers first, then their trigger functions and RPC
-- functions, and finally drop public.user_notifications. Dropping that table
-- permanently deletes notification history and read states. Its ON DELETE
-- CASCADE foreign keys also remove related notifications when a user, order,
-- or product request is deleted.
--
-- Order-status integration limitation: this repository does not establish the
-- production order-status writer. The trigger below records an event only
-- when auth.uid() resolves to an admin_users member. Service-role/backend
-- updates without auth.uid() intentionally produce no notification. Do not
-- weaken that membership check or accept a caller-supplied recipient. If a
-- trusted backend changes order statuses, integrate it through a separately
-- reviewed transaction-safe database function that authenticates the trusted
-- execution path, locks/loads the target order, and derives the recipient from
-- that order; verify the actual production writer before claiming coverage.
DO $preflight$
DECLARE
  v_column record;
  v_migration_role_bypasses_rls boolean;
  v_admin_users_owner oid;
  v_admin_users_force_rls boolean;
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'Apply the notification migration with a trusted database migration role';
  END IF;

  IF to_regclass('public.orders') IS NULL
     OR to_regclass('public.product_requests') IS NULL
     OR to_regclass('public.admin_users') IS NULL THEN
    RAISE EXCEPTION 'Expected public.orders, public.product_requests, and public.admin_users to exist';
  END IF;

  IF NOT has_table_privilege(current_user, 'public.admin_users', 'SELECT') THEN
    RAISE EXCEPTION 'The migration role must be able to verify public.admin_users membership';
  END IF;

  SELECT roles.rolsuper OR roles.rolbypassrls
  INTO v_migration_role_bypasses_rls
  FROM pg_catalog.pg_roles AS roles
  WHERE roles.rolname = current_user;

  SELECT relation.relowner, relation.relforcerowsecurity
  INTO v_admin_users_owner, v_admin_users_force_rls
  FROM pg_catalog.pg_class AS relation
  WHERE relation.oid = 'public.admin_users'::regclass;

  -- The SECURITY DEFINER trigger function is owned by the migration role.
  -- Require that role to see every admin membership row, regardless of
  -- policies evaluated using the caller's auth.uid().
  IF NOT coalesce(v_migration_role_bypasses_rls, false)
     AND (
       v_admin_users_owner <> (
         SELECT roles.oid
         FROM pg_catalog.pg_roles AS roles
         WHERE roles.rolname = current_user
       )
       OR coalesce(v_admin_users_force_rls, false)
     ) THEN
    RAISE EXCEPTION 'The notification trigger owner must bypass RLS or own admin_users without FORCE ROW LEVEL SECURITY';
  END IF;

  IF to_regclass('public.user_notifications') IS NOT NULL
     OR to_regprocedure('public.list_my_notifications(integer,integer)') IS NOT NULL
     OR to_regprocedure('public.get_my_unread_notification_count()') IS NOT NULL
     OR to_regprocedure('public.mark_notification_read(uuid)') IS NOT NULL
     OR to_regprocedure('public.mark_all_notifications_read()') IS NOT NULL
     OR to_regprocedure('public.record_order_status_notification()') IS NOT NULL
     OR to_regprocedure('public.record_product_request_notification()') IS NOT NULL THEN
    RAISE EXCEPTION 'A notification object already exists; inspect its schema, ownership, and grants before applying this migration';
  END IF;

  FOR v_column IN
    SELECT required.table_name, required.column_name, required.udt_name
    FROM (VALUES
      ('orders', 'id', 'uuid'),
      ('orders', 'buyer_id', 'uuid'),
      ('orders', 'order_status', 'text'),
      ('admin_users', 'user_id', 'uuid'),
      ('product_requests', 'id', 'uuid'),
      ('product_requests', 'buyer_id', 'uuid'),
      ('product_requests', 'status', 'text'),
      ('product_requests', 'buyer_message', 'text')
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

  -- Membership is tested with EXISTS; correctness does not depend on
  -- admin_users.user_id being unique. Do not require an unverified constraint.
END;
$preflight$;

-- Store only event type, related row IDs, and the buyer-facing event snapshot.
-- Never duplicate order addresses, contact details, product-request requirements, or admin notes.
CREATE TABLE public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  related_order_id uuid REFERENCES public.orders (id) ON DELETE CASCADE,
  related_product_request_id uuid REFERENCES public.product_requests (id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT user_notifications_event_valid CHECK (
    (
      notification_type = 'order_status_changed'
      AND related_order_id IS NOT NULL
      AND related_product_request_id IS NULL
      AND jsonb_typeof(payload) = 'object'
      AND jsonb_typeof(payload -> 'status') = 'string'
    )
    OR
    (
      notification_type = 'product_request_updated'
      AND related_product_request_id IS NOT NULL
      AND related_order_id IS NULL
      AND jsonb_typeof(payload) = 'object'
      AND jsonb_typeof(payload -> 'status') = 'string'
      AND (
        NOT (payload ? 'buyer_message')
        OR payload -> 'buyer_message' = 'null'::jsonb
        OR (
          jsonb_typeof(payload -> 'buyer_message') = 'string'
          AND char_length(payload ->> 'buyer_message') <= 2000
        )
      )
    )
  )
);

CREATE INDEX user_notifications_recipient_created_idx
  ON public.user_notifications (recipient_id, created_at DESC, id DESC);

CREATE INDEX user_notifications_recipient_unread_idx
  ON public.user_notifications (recipient_id, created_at DESC, id DESC)
  WHERE read_at IS NULL;

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

-- Buyers can read only their own notifications. No direct INSERT or UPDATE
-- grants are given; trusted trigger/RPC functions below own all writes.
CREATE POLICY user_notifications_read_own
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (recipient_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.user_notifications FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (
  id,
  notification_type,
  related_order_id,
  related_product_request_id,
  payload,
  created_at,
  read_at
) ON TABLE public.user_notifications TO authenticated;

-- SECURITY DEFINER trigger functions write in the originating transaction.
-- Checking current membership prevents non-admin updates from creating buyer alerts.
-- The repository currently has no order-status writer; this trigger supports
-- authenticated admin updates only. A service-role writer with no auth.uid()
-- would need an explicitly reviewed trusted event path before being supported.
CREATE FUNCTION public.record_order_status_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;

CREATE TRIGGER orders_notify_buyer_on_status_change
  AFTER UPDATE OF order_status ON public.orders
  FOR EACH ROW
  WHEN (
    OLD.order_status IS DISTINCT FROM NEW.order_status
    AND OLD.buyer_id IS NOT NULL
    AND NEW.buyer_id IS NOT DISTINCT FROM OLD.buyer_id
  )
  EXECUTE FUNCTION public.record_order_status_notification();

CREATE FUNCTION public.record_product_request_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.user_id = auth.uid()
  ) OR OLD.buyer_id IS NULL OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object('status', NEW.status);
  IF NEW.buyer_message IS DISTINCT FROM OLD.buyer_message THEN
    v_payload := v_payload || jsonb_build_object('buyer_message', NEW.buyer_message);
  END IF;

  INSERT INTO public.user_notifications (
    recipient_id,
    notification_type,
    related_product_request_id,
    payload
  )
  VALUES (
    OLD.buyer_id,
    'product_request_updated',
    NEW.id,
    v_payload
  );

  RETURN NEW;
END;
$function$;

CREATE TRIGGER product_requests_notify_buyer_on_response
  AFTER UPDATE OF status, buyer_message ON public.product_requests
  FOR EACH ROW
  WHEN (
    (
      OLD.status IS DISTINCT FROM NEW.status
      OR OLD.buyer_message IS DISTINCT FROM NEW.buyer_message
    )
    AND OLD.buyer_id IS NOT NULL
    AND NEW.buyer_id IS NOT DISTINCT FROM OLD.buyer_id
  )
  EXECUTE FUNCTION public.record_product_request_notification();

CREATE FUNCTION public.list_my_notifications(
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  notification_type text,
  related_order_id uuid,
  related_product_request_id uuid,
  payload jsonb,
  created_at timestamptz,
  read_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient_id uuid := auth.uid();
BEGIN
  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'Pagination values are invalid'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    notifications.id,
    notifications.notification_type,
    notifications.related_order_id,
    notifications.related_product_request_id,
    notifications.payload,
    notifications.created_at,
    notifications.read_at
  FROM public.user_notifications AS notifications
  WHERE notifications.recipient_id = v_recipient_id
  ORDER BY notifications.created_at DESC, notifications.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

CREATE FUNCTION public.get_my_unread_notification_count()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient_id uuid := auth.uid();
  v_unread_count bigint;
BEGIN
  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)
  INTO v_unread_count
  FROM public.user_notifications AS notifications
  WHERE notifications.recipient_id = v_recipient_id
    AND notifications.read_at IS NULL;

  RETURN v_unread_count;
END;
$function$;

CREATE FUNCTION public.mark_notification_read(p_notification_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient_id uuid := auth.uid();
BEGIN
  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'A notification ID is required'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.user_notifications AS notifications
  SET read_at = now()
  WHERE notifications.id = p_notification_id
    AND notifications.recipient_id = v_recipient_id
    AND notifications.read_at IS NULL;

  RETURN FOUND;
END;
$function$;

CREATE FUNCTION public.mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient_id uuid := auth.uid();
  v_updated_count integer;
BEGIN
  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.user_notifications AS notifications
  SET read_at = now()
  WHERE notifications.recipient_id = v_recipient_id
    AND notifications.read_at IS NULL;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_order_status_notification() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_product_request_notification() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.list_my_notifications(integer, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_my_unread_notification_count() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.list_my_notifications(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_unread_notification_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;

COMMIT;
