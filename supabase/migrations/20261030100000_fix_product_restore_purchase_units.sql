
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

