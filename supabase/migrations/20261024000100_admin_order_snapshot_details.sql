BEGIN;

DO $preflight$
DECLARE
  v_function oid;
  v_owner name;
  v_owner_oid oid;
  v_function_acl aclitem[];
  v_authenticated_oid oid;
  v_service_role_oid oid;
  v_anon_oid oid;
  v_result text;
  v_argument_names name[];
  v_default_count smallint;
  v_security_definer boolean;
  v_function_config text[];
  v_column record;
BEGIN
  v_function := to_regprocedure('public.admin_list_orders(integer,integer,text)');
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'Expected public.admin_list_orders(integer, integer, text) to exist before expanding its return type';
  END IF;

  SELECT
    pg_get_userbyid(functions.proowner),
    functions.proowner,
    functions.proacl,
    pg_get_function_result(functions.oid),
    functions.proargnames,
    functions.pronargdefaults,
    functions.prosecdef,
    functions.proconfig
  INTO
    v_owner,
    v_owner_oid,
    v_function_acl,
    v_result,
    v_argument_names,
    v_default_count,
    v_security_definer,
    v_function_config
  FROM pg_proc AS functions
  WHERE functions.oid = v_function;

  IF v_result <> 'TABLE(id uuid, order_number text, created_at timestamp with time zone, order_status text, payment_status text, subtotal numeric, total numeric, item_count bigint)'
     OR v_argument_names <> ARRAY[
       'p_limit', 'p_offset', 'p_status', 'id', 'order_number', 'created_at',
       'order_status', 'payment_status', 'subtotal', 'total', 'item_count'
     ]::name[]
     OR v_default_count <> 3
     OR NOT v_security_definer
     OR NOT coalesce(v_function_config @> ARRAY['search_path=public, pg_temp'], false) THEN
    RAISE EXCEPTION 'The existing admin_list_orders definition differs from the reviewed baseline; inspect it before applying this migration';
  END IF;

  IF v_owner <> current_user THEN
    RAISE EXCEPTION 'Run this migration as the existing admin_list_orders owner (%) so function ownership remains unchanged', v_owner;
  END IF;

  IF v_owner <> 'postgres' THEN
    RAISE EXCEPTION 'Expected public.admin_list_orders to be owned by postgres; found %', v_owner;
  END IF;

  v_authenticated_oid := to_regrole('authenticated');
  v_service_role_oid := to_regrole('service_role');
  v_anon_oid := to_regrole('anon');
  IF v_authenticated_oid IS NULL OR v_service_role_oid IS NULL OR v_anon_oid IS NULL THEN
    RAISE EXCEPTION 'Expected authenticated, service_role, and anon roles to exist';
  END IF;

  IF v_function_acl IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM aclexplode(v_function_acl) AS acl
       WHERE acl.grantee = v_authenticated_oid
         AND acl.privilege_type = 'EXECUTE'
         AND NOT acl.is_grantable
     )
     OR NOT EXISTS (
       SELECT 1
       FROM aclexplode(v_function_acl) AS acl
       WHERE acl.grantee = v_service_role_oid
         AND acl.privilege_type = 'EXECUTE'
         AND NOT acl.is_grantable
     )
     OR EXISTS (
       SELECT 1
       FROM aclexplode(v_function_acl) AS acl
       WHERE acl.privilege_type = 'EXECUTE'
         AND acl.grantee IN (0, v_anon_oid)
     )
     OR EXISTS (
       SELECT 1
       FROM aclexplode(v_function_acl) AS acl
       WHERE acl.privilege_type = 'EXECUTE'
         AND acl.grantee NOT IN (v_owner_oid, v_authenticated_oid, v_service_role_oid)
     ) THEN
    RAISE EXCEPTION 'Existing admin_list_orders direct ACL differs from the reviewed postgres-owner, authenticated, service_role, and no-PUBLIC-or-anon policy; inspect ACL entries before applying this migration';
  END IF;

  FOR v_column IN
    SELECT required.column_name, required.udt_name
    FROM (VALUES
      ('orders', 'id', 'uuid'),
      ('orders', 'order_number', 'int8'),
      ('orders', 'created_at', 'timestamptz'),
      ('orders', 'order_status', 'text'),
      ('orders', 'payment_status', 'text'),
      ('orders', 'subtotal', 'numeric'),
      ('orders', 'total', 'numeric'),
      ('orders', 'recipient_name', 'text'),
      ('orders', 'recipient_phone', 'text'),
      ('orders', 'address_label', 'text'),
      ('orders', 'address_line_1', 'text'),
      ('orders', 'address_line_2', 'text'),
      ('orders', 'address_area', 'text'),
      ('orders', 'address_city', 'text'),
      ('orders', 'address_state', 'text'),
      ('orders', 'address_pin_code', 'text'),
      ('orders', 'delivery_window', 'text'),
      ('orders', 'payment_method', 'text'),
      ('orders', 'delivery_charge', 'numeric'),
      ('orders', 'handling_charge', 'numeric'),
      ('order_items', 'id', 'uuid'),
      ('order_items', 'order_id', 'uuid'),
      ('admin_users', 'user_id', 'uuid')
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
END;
$preflight$;

DROP FUNCTION public.admin_list_orders(integer, integer, text);

CREATE FUNCTION public.admin_list_orders(
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0,
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  order_number text,
  created_at timestamptz,
  order_status text,
  payment_status text,
  subtotal numeric,
  total numeric,
  item_count bigint,
  recipient_name text,
  recipient_phone text,
  address_label text,
  address_line_1 text,
  address_line_2 text,
  address_area text,
  address_city text,
  address_state text,
  address_pin_code text,
  delivery_window text,
  payment_method text,
  delivery_charge numeric,
  handling_charge numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'Pagination values are invalid'
      USING ERRCODE = '22023';
  END IF;

  IF p_status IS NOT NULL
     AND p_status NOT IN (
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

  RETURN QUERY
  SELECT
    orders.id,
    orders.order_number::text,
    orders.created_at,
    orders.order_status,
    orders.payment_status,
    orders.subtotal,
    orders.total,
    (
      SELECT count(*)
      FROM public.order_items AS order_items
      WHERE order_items.order_id = orders.id
    ) AS item_count,
    orders.recipient_name,
    orders.recipient_phone,
    orders.address_label,
    orders.address_line_1,
    orders.address_line_2,
    orders.address_area,
    orders.address_city,
    orders.address_state,
    orders.address_pin_code,
    orders.delivery_window,
    orders.payment_method,
    orders.delivery_charge,
    orders.handling_charge
  FROM public.orders AS orders
  WHERE p_status IS NULL
     OR orders.order_status = p_status
  ORDER BY orders.created_at DESC, orders.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_orders(integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_orders(integer, integer, text) TO authenticated, service_role;

COMMIT;
