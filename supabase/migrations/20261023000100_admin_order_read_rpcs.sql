BEGIN;

CREATE OR REPLACE FUNCTION public.admin_list_orders(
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
  item_count bigint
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
    ) AS item_count
  FROM public.orders AS orders
  WHERE p_status IS NULL
     OR orders.order_status = p_status
  ORDER BY orders.created_at DESC, orders.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_order_items(
  p_order_id uuid
)
RETURNS TABLE (
  product_id uuid,
  product_name text,
  product_unit text,
  quantity numeric,
  unit_price numeric,
  line_total numeric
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

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'An order ID is required'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    order_items.product_id,
    order_items.product_name,
    order_items.product_unit,
    order_items.quantity,
    order_items.unit_price,
    order_items.line_total
  FROM public.order_items AS order_items
  WHERE order_items.order_id = p_order_id
  ORDER BY
    order_items.product_name,
    order_items.product_id NULLS LAST,
    order_items.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_orders(integer, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_order_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_orders(integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_order_items(uuid) TO authenticated;

COMMIT;
