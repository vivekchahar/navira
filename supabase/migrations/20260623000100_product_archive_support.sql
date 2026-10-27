BEGIN;

ALTER TABLE public.products
  ADD COLUMN is_archived boolean NOT NULL DEFAULT false;

ALTER POLICY "Read available products"
  ON public.products
  USING (is_archived = false);

CREATE POLICY "Admins can read all product listings"
  ON public.products
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS a
      WHERE a.user_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION public.admin_create_product(
  p_name_en text,
  p_name_hi text,
  p_category text,
  p_unit text,
  p_price numeric,
  p_image_url text DEFAULT NULL::text,
  p_is_available boolean DEFAULT true
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS a
    WHERE a.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF NULLIF(btrim(p_name_en), '') IS NULL
     OR NULLIF(btrim(p_name_hi), '') IS NULL
     OR NULLIF(btrim(p_category), '') IS NULL
     OR NULLIF(btrim(p_unit), '') IS NULL THEN
    RAISE EXCEPTION 'English name, Hindi name, category and unit are required';
  END IF;

  IF lower(btrim(p_unit)) <> 'kg' THEN
    RAISE EXCEPTION 'Product unit must be kg';
  END IF;

  IF p_price IS NULL OR p_price <= 0 OR p_price > 10000000 THEN
    RAISE EXCEPTION 'Price must be greater than 0 and no more than 10000000';
  END IF;

  IF p_is_available IS NULL THEN
    RAISE EXCEPTION 'Availability is required';
  END IF;

  IF p_image_url IS NOT NULL
     AND NULLIF(btrim(p_image_url), '') IS NULL THEN
    p_image_url := NULL;
  END IF;

  INSERT INTO public.products (
    id,
    name_en,
    name_hi,
    category,
    unit,
    price,
    image_url,
    is_available,
    created_at,
    updated_at
  )
  VALUES (
    gen_random_uuid(),
    btrim(p_name_en),
    btrim(p_name_hi),
    btrim(p_category),
    'kg',
    p_price,
    p_image_url,
    p_is_available,
    now(),
    now()
  )
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_product_listing(
  p_product_id uuid,
  p_price numeric,
  p_is_available boolean
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS a
    WHERE a.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_product_id IS NULL
     OR p_price IS NULL
     OR p_is_available IS NULL THEN
    RAISE EXCEPTION 'All product update fields are required';
  END IF;

  IF p_price <= 0 OR p_price > 10000000 THEN
    RAISE EXCEPTION 'Price must be greater than 0 and no more than 10000000';
  END IF;

  UPDATE public.products
  SET price = p_price,
      is_available = p_is_available,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_archive_product(
  p_product_id uuid
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS a
    WHERE a.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'A product ID is required';
  END IF;

  UPDATE public.products
  SET is_archived = true,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_restore_product(
  p_product_id uuid
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS a
    WHERE a.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'A product ID is required';
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  IF lower(trim(coalesce(v_product.unit, ''))) <> 'kg'
     OR v_product.price IS NULL
     OR v_product.price <= 0 THEN
    RAISE EXCEPTION 'Product must have a valid kg unit and positive price before it can be restored';
  END IF;

  UPDATE public.products
  SET is_archived = false,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_archive_product(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_restore_product(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_archive_product(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_restore_product(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_order(
  p_items jsonb,
  p_delivery_address_id uuid,
  p_delivery_window text,
  p_payment_method text,
  p_idempotency_key uuid
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_existing_order public.orders;
  v_order public.orders;
  v_address public.buyer_addresses;
  v_settings public.order_settings;
  v_subtotal numeric(12, 2);
  v_delivery_charge numeric(12, 2);
  v_handling_charge numeric(12, 2);
  v_requested_count integer;
  v_valid_count integer;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'An idempotency key is required';
  END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one order item is required';
  END IF;

  IF p_delivery_window NOT IN ('morning', 'later') THEN
    RAISE EXCEPTION 'Invalid delivery window';
  END IF;

  IF p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT *
  INTO v_existing_order
  FROM public.orders
  WHERE buyer_id = v_buyer_id
    AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN v_existing_order;
  END IF;

  SELECT *
  INTO v_address
  FROM public.buyer_addresses
  WHERE id = p_delivery_address_id
    AND user_id = v_buyer_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Delivery address is not owned by the current buyer';
  END IF;

  SELECT count(*)
  INTO v_requested_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric);

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, quantity numeric)
    WHERE requested.product_id IS NULL
       OR requested.quantity IS NULL
       OR requested.quantity <= 0
       OR requested.quantity > 10000
       OR requested.quantity <> round(requested.quantity, 3)
  ) THEN
    RAISE EXCEPTION
      'Each quantity must be greater than zero, no more than 10000, and have at most three decimal places';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, quantity numeric)
    GROUP BY requested.product_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate products are not allowed';
  END IF;

  SELECT count(*)
  INTO v_valid_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric)
  JOIN public.products
    ON products.id = requested.product_id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND lower(trim(coalesce(products.unit, ''))) = 'kg';

  IF v_requested_count <> v_valid_count THEN
    RAISE EXCEPTION
      'One or more products are unavailable, do not exist, or are not measured in kg';
  END IF;

  PERFORM products.id
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric)
  JOIN public.products
    ON products.id = requested.product_id
  FOR UPDATE;

  SELECT count(*)
  INTO v_valid_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric)
  JOIN public.products
    ON products.id = requested.product_id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND lower(trim(coalesce(products.unit, ''))) = 'kg';

  IF v_requested_count <> v_valid_count THEN
    RAISE EXCEPTION
      'One or more products are unavailable, do not exist, or are not measured in kg';
  END IF;

  SELECT round(coalesce(sum(
    requested.quantity * products.price
  ), 0), 2)
  INTO v_subtotal
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric)
  JOIN public.products
    ON products.id = requested.product_id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND lower(trim(coalesce(products.unit, ''))) = 'kg';

  SELECT *
  INTO v_settings
  FROM public.order_settings
  WHERE id = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order charge configuration is missing';
  END IF;

  v_delivery_charge := CASE
    WHEN v_subtotal > 0 THEN v_settings.delivery_charge
    ELSE 0
  END;

  v_handling_charge := CASE
    WHEN v_subtotal > 0 THEN v_settings.handling_charge
    ELSE 0
  END;

  INSERT INTO public.orders (
    buyer_id,
    delivery_address_id,
    order_status,
    payment_status,
    delivery_window,
    payment_method,
    subtotal,
    delivery_charge,
    handling_charge,
    total,
    address_label,
    recipient_name,
    recipient_phone,
    address_line_1,
    address_line_2,
    address_area,
    address_city,
    address_state,
    address_pin_code,
    idempotency_key
  )
  VALUES (
    v_buyer_id,
    v_address.id,
    'pending',
    CASE
      WHEN p_payment_method = 'cod' THEN 'not_required'
      ELSE 'unpaid'
    END,
    p_delivery_window,
    p_payment_method,
    v_subtotal,
    v_delivery_charge,
    v_handling_charge,
    v_subtotal + v_delivery_charge + v_handling_charge,
    v_address.label,
    v_address.recipient_name,
    v_address.phone,
    v_address.address_line1,
    v_address.address_line2,
    v_address.area,
    v_address.city,
    v_address.state,
    v_address.pincode,
    p_idempotency_key
  )
  RETURNING *
  INTO v_order;

  INSERT INTO public.order_items (
    order_id,
    product_id,
    product_name,
    product_unit,
    quantity,
    unit_price
  )
  SELECT
    v_order.id,
    products.id,
    coalesce(products.name_en, products.name_hi),
    products.unit,
    requested.quantity,
    products.price
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, quantity numeric)
  JOIN public.products
    ON products.id = requested.product_id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND lower(trim(coalesce(products.unit, ''))) = 'kg';

  RETURN v_order;

EXCEPTION
  WHEN unique_violation THEN
    SELECT *
    INTO v_existing_order
    FROM public.orders
    WHERE buyer_id = v_buyer_id
      AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN v_existing_order;
    END IF;

    RAISE;
END;
$function$;

COMMIT;
