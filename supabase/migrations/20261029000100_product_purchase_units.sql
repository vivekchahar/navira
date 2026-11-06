BEGIN;

CREATE TABLE public.product_purchase_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  unit_name text NOT NULL CHECK (length(btrim(unit_name)) BETWEEN 1 AND 40),
  price numeric(12, 2) NOT NULL CHECK (price > 0 AND price <= 10000000),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX product_purchase_units_product_order_idx
  ON public.product_purchase_units (product_id, sort_order, created_at, id);

INSERT INTO public.product_purchase_units (product_id, unit_name, price, is_active, sort_order)
SELECT products.id, btrim(products.unit), products.price, true, 0
FROM public.products AS products
WHERE NULLIF(btrim(products.unit), '') IS NOT NULL
  AND products.price > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.product_purchase_units AS existing
    WHERE existing.product_id = products.id
  );

ALTER TABLE public.product_purchase_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_purchase_units FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_purchase_units TO anon, authenticated;

CREATE POLICY "Buyers can read active purchase units for available products"
  ON public.product_purchase_units
  FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1
      FROM public.products
      WHERE products.id = product_purchase_units.product_id
        AND products.is_available = true
        AND products.is_archived = false
    )
  );

CREATE POLICY "Admins can read all product purchase units"
  ON public.product_purchase_units
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS admins
      WHERE admins.user_id = auth.uid()
    )
  );

ALTER TABLE public.order_items
  ADD COLUMN purchase_unit_id uuid NULL
  REFERENCES public.product_purchase_units(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.admin_create_product_with_units(
  p_name_en text,
  p_name_hi text,
  p_category text,
  p_units jsonb,
  p_image_url text DEFAULT NULL,
  p_is_available boolean DEFAULT true
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
  v_default_unit text;
  v_default_price numeric(12, 2);
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(btrim(p_name_en), '') IS NULL
     OR NULLIF(btrim(p_name_hi), '') IS NULL
     OR NULLIF(btrim(p_category), '') IS NULL THEN
    RAISE EXCEPTION 'English name, Hindi name and category are required';
  END IF;
  IF p_is_available IS NULL THEN
    RAISE EXCEPTION 'Product availability is required';
  END IF;
  IF jsonb_typeof(p_units) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_units) = 0 THEN
    RAISE EXCEPTION 'At least one purchase unit is required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE NULLIF(btrim(options.unit_name), '') IS NULL
       OR length(btrim(options.unit_name)) > 40
       OR options.price IS NULL
       OR options.price <= 0
       OR options.price > 10000000
       OR options.price <> round(options.price, 2)
       OR options.is_active IS NULL
       OR options.sort_order IS NULL
       OR options.sort_order < 0
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    GROUP BY lower(btrim(options.unit_name))
    HAVING count(*) > 1
  ) OR NOT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.is_active = true
  ) THEN
    RAISE EXCEPTION 'Purchase units must have unique labels, valid independent prices, and at least one active option';
  END IF;

  SELECT btrim(options.unit_name), options.price
  INTO v_default_unit, v_default_price
  FROM jsonb_to_recordset(p_units)
    AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
  WHERE options.is_active = true
  ORDER BY options.sort_order, options.unit_name
  LIMIT 1;

  INSERT INTO public.products (
    id, name_en, name_hi, category, unit, price, image_url,
    is_available, is_archived, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(), btrim(p_name_en), btrim(p_name_hi), btrim(p_category),
    v_default_unit, v_default_price, NULLIF(btrim(p_image_url), ''),
    p_is_available, false, now(), now()
  )
  RETURNING * INTO v_product;

  INSERT INTO public.product_purchase_units (product_id, unit_name, price, is_active, sort_order)
  SELECT v_product.id, btrim(options.unit_name), options.price, options.is_active, options.sort_order
  FROM jsonb_to_recordset(p_units)
    AS options(unit_name text, price numeric, is_active boolean, sort_order integer)
  ORDER BY options.sort_order, options.unit_name;

  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_product_purchase_units(
  p_product_id uuid,
  p_units jsonb
)
RETURNS SETOF public.product_purchase_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
  v_option record;
  v_saved public.product_purchase_units;
  v_active_unit text;
  v_active_price numeric(12, 2);
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'A product ID is required';
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF jsonb_typeof(p_units) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_units) = 0 THEN
    RAISE EXCEPTION 'At least one purchase unit is required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE NULLIF(btrim(options.unit_name), '') IS NULL
       OR length(btrim(options.unit_name)) > 40
       OR options.price IS NULL
       OR options.price <= 0
       OR options.price > 10000000
       OR options.price <> round(options.price, 2)
       OR options.is_active IS NULL
       OR options.sort_order IS NULL
       OR options.sort_order < 0
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    GROUP BY lower(btrim(options.unit_name))
    HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.option_id IS NOT NULL
    GROUP BY options.option_id
    HAVING count(*) > 1
  ) OR NOT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    WHERE options.is_active = true
  ) THEN
    RAISE EXCEPTION 'Purchase units must have unique labels, valid independent prices, and at least one active option';
  END IF;

  UPDATE public.product_purchase_units
  SET is_active = false, updated_at = now()
  WHERE product_id = p_product_id;

  FOR v_option IN
    SELECT *
    FROM jsonb_to_recordset(p_units)
      AS options(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer)
    ORDER BY options.sort_order, options.unit_name
  LOOP
    IF v_option.option_id IS NULL THEN
      INSERT INTO public.product_purchase_units (
        product_id, unit_name, price, is_active, sort_order, updated_at
      ) VALUES (
        p_product_id, btrim(v_option.unit_name), v_option.price,
        v_option.is_active, v_option.sort_order, now()
      ) RETURNING * INTO v_saved;
    ELSE
      UPDATE public.product_purchase_units
      SET unit_name = btrim(v_option.unit_name),
          price = v_option.price,
          is_active = v_option.is_active,
          sort_order = v_option.sort_order,
          updated_at = now()
      WHERE id = v_option.option_id AND product_id = p_product_id
      RETURNING * INTO v_saved;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase unit does not belong to this product';
      END IF;
    END IF;
  END LOOP;

  SELECT unit_name, price INTO v_active_unit, v_active_price
  FROM public.product_purchase_units
  WHERE product_id = p_product_id AND is_active = true
  ORDER BY sort_order, created_at, id
  LIMIT 1;

  UPDATE public.products
  SET unit = v_active_unit, price = v_active_price, updated_at = now()
  WHERE id = p_product_id;

  RETURN QUERY
  SELECT * FROM public.product_purchase_units
  WHERE product_id = p_product_id
  ORDER BY sort_order, created_at, id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_product_availability(
  p_product_id uuid,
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
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_product_id IS NULL OR p_is_available IS NULL THEN
    RAISE EXCEPTION 'Product ID and availability are required';
  END IF;
  UPDATE public.products
  SET is_available = p_is_available, updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  RETURN v_product;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_restore_product(p_product_id uuid)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users AS admins WHERE admins.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_product_id IS NULL THEN RAISE EXCEPTION 'A product ID is required'; END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.product_purchase_units
    WHERE product_id = p_product_id AND is_active = true AND price > 0
  ) THEN
    RAISE EXCEPTION 'Product needs an active purchase unit with a valid price before it can be restored';
  END IF;
  UPDATE public.products SET is_archived = false, updated_at = now()
  WHERE id = p_product_id RETURNING * INTO v_product;
  RETURN v_product;
END;
$function$;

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
BEGIN
  IF lower(btrim(coalesce(p_unit, ''))) <> 'kg' THEN
    RAISE EXCEPTION 'Legacy product creation supports kg only';
  END IF;

  RETURN public.admin_create_product_with_units(
    p_name_en,
    p_name_hi,
    p_category,
    jsonb_build_array(jsonb_build_object(
      'unit_name', 'kg',
      'price', p_price,
      'is_active', true,
      'sort_order', 0
    )),
    p_image_url,
    p_is_available
  );
END;
$function$;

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
  IF v_buyer_id IS NULL THEN RAISE EXCEPTION 'Authentication is required'; END IF;
  IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'An idempotency key is required'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one order item is required';
  END IF;
  IF p_delivery_window NOT IN ('morning', 'later') THEN RAISE EXCEPTION 'Invalid delivery window'; END IF;
  IF p_payment_method NOT IN ('cod', 'upi') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;

  SELECT * INTO v_existing_order FROM public.orders
  WHERE buyer_id = v_buyer_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN v_existing_order; END IF;

  SELECT * INTO v_address FROM public.buyer_addresses
  WHERE id = p_delivery_address_id AND user_id = v_buyer_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery address is not owned by the current buyer'; END IF;

  SELECT count(*) INTO v_requested_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric);

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE requested.product_id IS NULL
       OR requested.purchase_unit_id IS NULL
       OR requested.quantity IS NULL
       OR requested.quantity <= 0
       OR requested.quantity > 10000
       OR requested.quantity <> round(requested.quantity, 3)
  ) THEN
    RAISE EXCEPTION 'Each item needs a product, active purchase unit, and valid quantity';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
    GROUP BY requested.product_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate products are not allowed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
    JOIN public.product_purchase_units AS units
      ON units.id = requested.purchase_unit_id
     AND units.product_id = requested.product_id
    WHERE lower(btrim(units.unit_name)) NOT IN ('kg', 'kilogram', 'kilograms')
      AND requested.quantity <> trunc(requested.quantity)
  ) THEN
    RAISE EXCEPTION 'Quantities for non-weight purchase units must be whole numbers';
  END IF;

  SELECT count(*) INTO v_valid_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id AND units.product_id = products.id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND units.is_active = true;
  IF v_requested_count <> v_valid_count THEN
    RAISE EXCEPTION 'One or more products or purchase units are unavailable';
  END IF;

  PERFORM products.id
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id AND units.product_id = products.id
  FOR UPDATE OF products, units;

  SELECT count(*) INTO v_valid_count
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id AND units.product_id = products.id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND units.is_active = true;
  IF v_requested_count <> v_valid_count THEN
    RAISE EXCEPTION 'One or more products or purchase units are unavailable';
  END IF;

  SELECT round(coalesce(sum(requested.quantity * units.price), 0), 2)
  INTO v_subtotal
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id AND units.product_id = products.id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND units.is_active = true;

  SELECT * INTO v_settings FROM public.order_settings WHERE id = true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order charge configuration is missing'; END IF;
  v_delivery_charge := CASE WHEN v_subtotal > 0 THEN v_settings.delivery_charge ELSE 0 END;
  v_handling_charge := CASE WHEN v_subtotal > 0 THEN v_settings.handling_charge ELSE 0 END;

  INSERT INTO public.orders (
    buyer_id, delivery_address_id, order_status, payment_status,
    delivery_window, payment_method, subtotal, delivery_charge,
    handling_charge, total, address_label, recipient_name, recipient_phone,
    address_line_1, address_line_2, address_area, address_city,
    address_state, address_pin_code, idempotency_key
  ) VALUES (
    v_buyer_id, v_address.id, 'pending',
    CASE WHEN p_payment_method = 'cod' THEN 'not_required' ELSE 'unpaid' END,
    p_delivery_window, p_payment_method, v_subtotal, v_delivery_charge,
    v_handling_charge, v_subtotal + v_delivery_charge + v_handling_charge,
    v_address.label, v_address.recipient_name, v_address.phone,
    v_address.address_line1, v_address.address_line2, v_address.area,
    v_address.city, v_address.state, v_address.pincode, p_idempotency_key
  ) RETURNING * INTO v_order;

  INSERT INTO public.order_items (
    order_id, product_id, purchase_unit_id, product_name, product_unit,
    quantity, unit_price
  )
  SELECT v_order.id, products.id, units.id,
    coalesce(products.name_en, products.name_hi), units.unit_name,
    requested.quantity, units.price
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id AND units.product_id = products.id
  WHERE products.is_available = true
    AND products.is_archived = false
    AND units.is_active = true;

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing_order FROM public.orders
    WHERE buyer_id = v_buyer_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing_order; END IF;
    RAISE;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_product_with_units(text, text, text, jsonb, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_create_product(text, text, text, text, numeric, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_save_product_purchase_units(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_product_availability(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_product_listing(uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_product_with_units(text, text, text, jsonb, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product(text, text, text, text, numeric, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_product_purchase_units(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_product_availability(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid) TO authenticated;

COMMIT;