BEGIN;

CREATE OR REPLACE FUNCTION public.admin_update_product_details(
  p_product_id uuid,
  p_name_en text,
  p_name_hi text,
  p_category text,
  p_image_url text,
  p_is_available boolean
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  v_product public.products;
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
     OR NULLIF(btrim(COALESCE(p_name_hi, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_category, '')), '') IS NULL
     OR p_is_available IS NULL THEN
    RAISE EXCEPTION 'Product ID, names, category, and availability are required';
  END IF;

  IF p_image_url IS NOT NULL AND p_image_url !~ '^products/[^/]+$' THEN
    RAISE EXCEPTION 'Product image path is invalid';
  END IF;

  SELECT products.*
  INTO v_product
  FROM public.products AS products
  WHERE products.id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  UPDATE public.products
  SET name_en = btrim(p_name_en),
      name_hi = btrim(p_name_hi),
      category = btrim(p_category),
      image_url = p_image_url,
      is_available = p_is_available,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_product_details(uuid, text, text, text, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_product_details(uuid, text, text, text, text, boolean)
  TO authenticated;

COMMIT;
