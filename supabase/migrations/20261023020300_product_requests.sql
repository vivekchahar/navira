BEGIN;

DO $migration_guard$
BEGIN
  IF current_user IN ('anon', 'authenticated', 'authenticator') THEN
    RAISE EXCEPTION 'Apply the product-request migration with a trusted database migration role';
  END IF;

  IF NOT has_table_privilege(current_user, 'public.admin_users', 'SELECT') THEN
    RAISE EXCEPTION 'The migration role must be able to verify public.admin_users membership for SECURITY DEFINER operations';
  END IF;

  IF to_regclass('public.product_requests') IS NOT NULL THEN
    RAISE EXCEPTION 'public.product_requests already exists; inspect its schema and privileges before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS routines
    WHERE routines.pronamespace = 'public'::regnamespace
      AND routines.proname = ANY (ARRAY[
        'set_product_requests_updated_at',
        'submit_product_request',
        'list_my_product_requests',
        'admin_list_product_requests',
        'admin_update_product_request'
      ])
  ) THEN
    RAISE EXCEPTION 'A product-request function already exists in public; inspect its signature, owner, and privileges before applying this migration';
  END IF;
END;
$migration_guard$;

-- The trusted migration role becomes the table and SECURITY DEFINER function owner.
CREATE TABLE public.product_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  product_name text NOT NULL,
  quantity_kg numeric(12, 3) NOT NULL,
  requirements text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  admin_note text,
  buyer_message text,
  idempotency_key uuid NOT NULL,
  CONSTRAINT product_requests_name_valid
    CHECK (
      product_name = regexp_replace(product_name, '^[[:space:]]+|[[:space:]]+$', '', 'g')
      AND char_length(product_name) BETWEEN 2 AND 120
    ),
  CONSTRAINT product_requests_quantity_valid
    CHECK (quantity_kg > 0 AND quantity_kg <= 100000),
  CONSTRAINT product_requests_requirements_valid
    CHECK (requirements IS NULL OR char_length(requirements) <= 1000),
  CONSTRAINT product_requests_status_valid
    CHECK (status IN ('pending', 'reviewing', 'sourcing', 'available', 'unable_to_source')),
  CONSTRAINT product_requests_buyer_idempotency_unique
    UNIQUE (buyer_id, idempotency_key)
);

CREATE INDEX product_requests_buyer_created_idx
  ON public.product_requests (buyer_id, created_at DESC, id DESC);

CREATE INDEX product_requests_status_created_idx
  ON public.product_requests (status, created_at DESC, id DESC);

ALTER TABLE public.product_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY product_requests_read_own
  ON public.product_requests
  FOR SELECT
  TO authenticated
  USING (buyer_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.product_requests FROM PUBLIC, anon, authenticated, service_role;
REVOKE SELECT (admin_note) ON TABLE public.product_requests FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (
  id,
  product_name,
  quantity_kg,
  requirements,
  status,
  created_at,
  updated_at,
  buyer_message
) ON TABLE public.product_requests TO authenticated;

CREATE FUNCTION public.set_product_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_product_requests_updated_at() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER product_requests_set_updated_at
  BEFORE UPDATE ON public.product_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_product_requests_updated_at();

CREATE FUNCTION public.submit_product_request(
  p_product_name text,
  p_quantity_kg numeric,
  p_requirements text,
  p_idempotency_key uuid
)
RETURNS TABLE (
  id uuid,
  product_name text,
  quantity_kg numeric,
  requirements text,
  status text,
  buyer_message text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_product_name text := regexp_replace(COALESCE(p_product_name, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_requirements text := NULLIF(regexp_replace(COALESCE(p_requirements, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_request public.product_requests;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_product_name) < 2 OR char_length(v_product_name) > 120 THEN
    RAISE EXCEPTION 'Product name must contain between 2 and 120 characters'
      USING ERRCODE = '22023';
  END IF;

  IF p_quantity_kg IS NULL
     OR p_quantity_kg <= 0
     OR p_quantity_kg > 100000
     OR p_quantity_kg <> trunc(p_quantity_kg, 3) THEN
    RAISE EXCEPTION 'Quantity must be greater than 0, no more than 100000 kg, and have at most 3 decimal places'
      USING ERRCODE = '22023';
  END IF;

  IF v_requirements IS NOT NULL AND char_length(v_requirements) > 1000 THEN
    RAISE EXCEPTION 'Requirements must not exceed 1000 characters'
      USING ERRCODE = '22023';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'An idempotency key is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.product_requests AS requests (
    buyer_id,
    product_name,
    quantity_kg,
    requirements,
    idempotency_key
  )
  VALUES (
    v_buyer_id,
    v_product_name,
    p_quantity_kg,
    v_requirements,
    p_idempotency_key
  )
  ON CONFLICT (buyer_id, idempotency_key) DO NOTHING
  RETURNING requests.* INTO v_request;

  IF NOT FOUND THEN
    SELECT requests.*
    INTO v_request
    FROM public.product_requests AS requests
    WHERE requests.buyer_id = v_buyer_id
      AND requests.idempotency_key = p_idempotency_key
    FOR UPDATE;

    IF NOT FOUND
       OR v_request.product_name <> v_product_name
       OR v_request.quantity_kg <> p_quantity_kg
       OR v_request.requirements IS DISTINCT FROM v_requirements THEN
      RAISE EXCEPTION 'The idempotency key has already been used for a different request'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    v_request.id,
    v_request.product_name,
    v_request.quantity_kg,
    v_request.requirements,
    v_request.status,
    v_request.buyer_message,
    v_request.created_at,
    v_request.updated_at;
END;
$function$;

CREATE FUNCTION public.list_my_product_requests(
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  product_name text,
  quantity_kg numeric,
  requirements text,
  status text,
  buyer_message text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
BEGIN
  IF v_buyer_id IS NULL THEN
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
    requests.id,
    requests.product_name,
    requests.quantity_kg,
    requests.requirements,
    requests.status,
    requests.buyer_message,
    requests.created_at,
    requests.updated_at
  FROM public.product_requests AS requests
  WHERE requests.buyer_id = v_buyer_id
  ORDER BY requests.created_at DESC, requests.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

CREATE FUNCTION public.admin_list_product_requests(
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0,
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  product_name text,
  quantity_kg numeric,
  requirements text,
  status text,
  buyer_message text,
  admin_note text,
  created_at timestamptz,
  updated_at timestamptz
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
     AND p_status NOT IN ('pending', 'reviewing', 'sourcing', 'available', 'unable_to_source') THEN
    RAISE EXCEPTION 'Product request status is invalid'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    requests.id,
    requests.product_name,
    requests.quantity_kg,
    requests.requirements,
    requests.status,
    requests.buyer_message,
    requests.admin_note,
    requests.created_at,
    requests.updated_at
  FROM public.product_requests AS requests
  WHERE p_status IS NULL OR requests.status = p_status
  ORDER BY requests.created_at DESC, requests.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

CREATE FUNCTION public.admin_update_product_request(
  p_request_id uuid,
  p_status text,
  p_buyer_message text,
  p_admin_note text
)
RETURNS TABLE (
  id uuid,
  product_name text,
  quantity_kg numeric,
  requirements text,
  status text,
  buyer_message text,
  admin_note text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_request public.product_requests;
  v_buyer_message text := NULLIF(btrim(COALESCE(p_buyer_message, '')), '');
  v_admin_note text := NULLIF(btrim(COALESCE(p_admin_note, '')), '');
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

  IF p_request_id IS NULL
     OR p_status IS NULL
     OR p_status NOT IN ('pending', 'reviewing', 'sourcing', 'available', 'unable_to_source') THEN
    RAISE EXCEPTION 'Request ID or status is invalid'
      USING ERRCODE = '22023';
  END IF;

  IF (v_buyer_message IS NOT NULL AND char_length(v_buyer_message) > 2000)
     OR (v_admin_note IS NOT NULL AND char_length(v_admin_note) > 4000) THEN
    RAISE EXCEPTION 'Request message or note exceeds the allowed length'
      USING ERRCODE = '22023';
  END IF;

  SELECT requests.*
  INTO v_request
  FROM public.product_requests AS requests
  WHERE requests.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product request not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_status <> v_request.status
     AND NOT (
       (v_request.status = 'pending' AND p_status IN ('reviewing', 'unable_to_source'))
       OR (v_request.status = 'reviewing' AND p_status IN ('sourcing', 'available', 'unable_to_source'))
       OR (v_request.status = 'sourcing' AND p_status IN ('available', 'unable_to_source'))
     ) THEN
    RAISE EXCEPTION 'Product request status transition is not permitted'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.product_requests AS requests
  SET status = p_status,
      buyer_message = COALESCE(v_buyer_message, requests.buyer_message),
      admin_note = COALESCE(v_admin_note, requests.admin_note)
  WHERE requests.id = p_request_id
  RETURNING requests.* INTO v_request;

  RETURN QUERY
  SELECT
    v_request.id,
    v_request.product_name,
    v_request.quantity_kg,
    v_request.requirements,
    v_request.status,
    v_request.buyer_message,
    v_request.admin_note,
    v_request.created_at,
    v_request.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_product_request(text, numeric, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.list_my_product_requests(integer, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_product_requests(integer, integer, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_product_request(uuid, text, text, text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.submit_product_request(text, numeric, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_product_requests(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_product_requests(integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_product_request(uuid, text, text, text) TO authenticated;

COMMIT;
