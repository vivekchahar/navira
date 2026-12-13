BEGIN;

DO $preflight$
DECLARE
  v_instruction_type text;
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator', 'service_role') THEN
    RAISE EXCEPTION 'Apply the delivery-window migration with a trusted database migration role';
  END IF;

  IF to_regclass('public.orders') IS NULL
     OR to_regprocedure('public.create_order(jsonb, uuid, text, text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'Expected public.orders and public.create_order(jsonb, uuid, text, text, uuid)';
  END IF;

  SELECT columns.data_type
  INTO v_instruction_type
  FROM information_schema.columns AS columns
  WHERE columns.table_schema = 'public'
    AND columns.table_name = 'orders'
    AND columns.column_name = 'delivery_instruction';

  IF v_instruction_type IS NOT NULL AND v_instruction_type <> 'text' THEN
    RAISE EXCEPTION 'public.orders.delivery_instruction exists with incompatible type %', v_instruction_type;
  END IF;
END;
$preflight$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_instruction text;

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
SET search_path TO pg_catalog, pg_temp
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
  v_inserted_count integer;
  v_product_id uuid;
  v_variant_id uuid;
  v_purchase_unit_id uuid;
  v_delivery_window text;
  v_delivery_instruction text;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'An idempotency key is required';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Order items must be passed as a JSON array';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one order item is required';
  END IF;

  IF p_delivery_window IN ('early_morning', 'morning', 'later') THEN
    v_delivery_window := p_delivery_window;
    v_delivery_instruction := NULL;
  ELSIF left(p_delivery_window, 7) = 'custom:' THEN
    v_delivery_instruction := btrim(substr(p_delivery_window, 8));
    IF char_length(v_delivery_instruction) NOT BETWEEN 1 AND 160
       OR v_delivery_instruction ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'A custom delivery instruction must contain 1 to 160 printable characters';
    END IF;
    v_delivery_window := 'custom';
  ELSE
    RAISE EXCEPTION 'Invalid delivery window';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT orders.*
  INTO v_existing_order
  FROM public.orders AS orders
  WHERE orders.buyer_id = v_buyer_id
    AND orders.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_order;
  END IF;

  SELECT addresses.*
  INTO v_address
  FROM public.buyer_addresses AS addresses
  WHERE addresses.id = p_delivery_address_id
    AND addresses.user_id = v_buyer_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery address is not owned by the current buyer';
  END IF;

  v_requested_count := jsonb_array_length(p_items);

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE requested.product_id IS NULL
       OR requested.purchase_unit_id IS NULL
       OR requested.quantity IS NULL
       OR requested.quantity <= 0
       OR requested.quantity > 10000
       OR requested.quantity <> round(requested.quantity, 3)
  ) THEN
    RAISE EXCEPTION 'Each item needs a valid product, purchase unit, and quantity';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    GROUP BY requested.product_id, requested.variant_id, requested.purchase_unit_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate product, variant, and purchase-unit lines are not allowed';
  END IF;

  FOR v_product_id IN
    SELECT DISTINCT requested.product_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    ORDER BY requested.product_id
  LOOP
    PERFORM products.id
    FROM public.products AS products
    WHERE products.id = v_product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested product was not found';
    END IF;
  END LOOP;

  FOR v_variant_id IN
    SELECT DISTINCT requested.variant_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE requested.variant_id IS NOT NULL
    ORDER BY requested.variant_id
  LOOP
    PERFORM variants.id
    FROM public.product_variants AS variants
    WHERE variants.id = v_variant_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested variant was not found';
    END IF;
  END LOOP;

  FOR v_purchase_unit_id IN
    SELECT DISTINCT requested.purchase_unit_id
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    ORDER BY requested.purchase_unit_id
  LOOP
    PERFORM units.id
    FROM public.product_purchase_units AS units
    WHERE units.id = v_purchase_unit_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Requested purchase unit was not found';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items)
      AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.products AS products
      JOIN public.product_purchase_units AS units
        ON units.id = requested.purchase_unit_id
       AND units.product_id = requested.product_id
      LEFT JOIN public.product_variants AS variants
        ON variants.id = requested.variant_id
       AND variants.product_id = requested.product_id
      WHERE products.id = requested.product_id
        AND products.is_available = true
        AND products.is_archived = false
        AND units.is_active = true
        AND units.price > 0
        AND units.price <= 10000000
        AND units.price = round(units.price, 2)
        AND length(btrim(units.unit_name)) BETWEEN 1 AND 40
        AND (
          (
            requested.variant_id IS NULL
            AND units.variant_id IS NULL
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_variants AS any_variants
              WHERE any_variants.product_id = requested.product_id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_purchase_units AS variant_units
              WHERE variant_units.product_id = requested.product_id
                AND variant_units.variant_id IS NOT NULL
            )
          )
          OR
          (
            requested.variant_id IS NOT NULL
            AND variants.id IS NOT NULL
            AND variants.is_available = true
            AND variants.is_archived = false
            AND units.variant_id = requested.variant_id
            AND NOT EXISTS (
              SELECT 1
              FROM public.product_purchase_units AS parent_units
              WHERE parent_units.product_id = requested.product_id
                AND parent_units.variant_id IS NULL
            )
          )
        )
        AND (
          lower(btrim(units.unit_name)) IN ('kg', 'kilogram', 'kilograms')
          OR requested.quantity = trunc(requested.quantity)
        )
    )
  ) THEN
    RAISE EXCEPTION 'One or more requested lines contain an invalid product, variant, or purchase-unit combination';
  END IF;

  SELECT round(sum(requested.quantity * units.price), 2)
  INTO v_subtotal
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id
   AND units.product_id = requested.product_id;

  SELECT settings.*
  INTO v_settings
  FROM public.order_settings AS settings
  WHERE settings.id = true
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order charge configuration is missing';
  END IF;

  v_delivery_charge := CASE WHEN v_subtotal > 0 THEN v_settings.delivery_charge ELSE 0 END;
  v_handling_charge := CASE WHEN v_subtotal > 0 THEN v_settings.handling_charge ELSE 0 END;

  INSERT INTO public.orders (
    buyer_id,
    delivery_address_id,
    order_status,
    payment_status,
    delivery_window,
    delivery_instruction,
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
    CASE WHEN p_payment_method = 'cod' THEN 'not_required' ELSE 'unpaid' END,
    v_delivery_window,
    v_delivery_instruction,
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
  RETURNING * INTO v_order;

  INSERT INTO public.order_items (
    order_id,
    product_id,
    variant_id,
    purchase_unit_id,
    product_name,
    variant_name,
    product_unit,
    quantity,
    unit_price
  )
  SELECT
    v_order.id,
    requested.product_id,
    requested.variant_id,
    requested.purchase_unit_id,
    COALESCE(products.name_en, products.name_hi),
    COALESCE(variants.name_en, variants.name_hi),
    units.unit_name,
    requested.quantity,
    units.price
  FROM jsonb_to_recordset(p_items)
    AS requested(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric)
  JOIN public.products AS products
    ON products.id = requested.product_id
  JOIN public.product_purchase_units AS units
    ON units.id = requested.purchase_unit_id
   AND units.product_id = requested.product_id
  LEFT JOIN public.product_variants AS variants
    ON variants.id = requested.variant_id
   AND variants.product_id = requested.product_id
  ORDER BY requested.product_id, requested.variant_id NULLS FIRST, requested.purchase_unit_id;

  GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
  IF v_inserted_count <> v_requested_count THEN
    RAISE EXCEPTION 'Checkout line count changed during validation; no order was committed';
  END IF;

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    SELECT orders.*
    INTO v_existing_order
    FROM public.orders AS orders
    WHERE orders.buyer_id = v_buyer_id
      AND orders.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_order;
    END IF;
    RAISE;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated, postgres, service_role;
GRANT EXECUTE ON FUNCTION public.create_order(jsonb, uuid, text, text, uuid)
  TO authenticated, postgres, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
