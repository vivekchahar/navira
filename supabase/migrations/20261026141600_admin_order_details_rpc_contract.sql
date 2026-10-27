BEGIN;

CREATE OR REPLACE FUNCTION public.admin_get_order_details(p_order_id uuid)
RETURNS TABLE (
  id uuid,
  order_number text,
  created_at timestamptz,
  order_status text,
  payment_status text,
  recipient_name text,
  recipient_phone text,
  delivery_window text,
  payment_method text,
  address_label text,
  address_line_1 text,
  address_line_2 text,
  address_area text,
  address_city text,
  address_state text,
  address_pin_code text,
  subtotal numeric,
  delivery_charge numeric,
  handling_charge numeric,
  total numeric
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
    orders.id,
    orders.order_number::text,
    orders.created_at,
    orders.order_status,
    orders.payment_status,
    orders.recipient_name,
    orders.recipient_phone,
    orders.delivery_window,
    orders.payment_method,
    orders.address_label,
    orders.address_line_1,
    orders.address_line_2,
    orders.address_area,
    orders.address_city,
    orders.address_state,
    orders.address_pin_code,
    orders.subtotal,
    orders.delivery_charge,
    orders.handling_charge,
    orders.total
  FROM public.orders AS orders
  WHERE orders.id = p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_order_details(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_order_details(uuid) TO authenticated;

COMMIT;
