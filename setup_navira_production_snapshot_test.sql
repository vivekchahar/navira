-- ISOLATED LOCAL TEST DATABASE ONLY.
-- Apply this file only after connecting to the separately created
-- navira_production_snapshot_test database.
--
-- The repository does not contain the complete production CREATE TABLE
-- definition for public.order_items. This harness reproduces every column
-- required by the production migration and regression test, with the
-- production-verified baseline function and trigger behavior.

\set ON_ERROR_STOP on

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE public.order_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  product_unit text NOT NULL,
  quantity numeric NOT NULL,
  unit_price numeric NOT NULL,
  line_total numeric NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  purchase_unit_id uuid NULL,
  variant_id uuid NULL,
  variant_name text NULL
);

CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_changes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.product_name IS DISTINCT FROM OLD.product_name
     OR NEW.product_unit IS DISTINCT FROM OLD.product_unit
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price IS DISTINCT FROM OLD.unit_price THEN
    RAISE EXCEPTION 'Order item snapshots are immutable';
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.prevent_order_item_snapshot_changes() OWNER TO postgres;

CREATE TRIGGER order_items_prevent_snapshot_changes
BEFORE UPDATE ON public.order_items
FOR EACH ROW
EXECUTE FUNCTION public.prevent_order_item_snapshot_changes();

INSERT INTO public.order_items (
  id,
  order_id,
  product_id,
  product_name,
  product_unit,
  quantity,
  unit_price,
  line_total,
  created_at,
  purchase_unit_id,
  variant_id,
  variant_name
)
VALUES
  (
    '00000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'Local Rice',
    'kg',
    2,
    125.00,
    250.00,
    now(),
    NULL,
    NULL,
    NULL
  ),
  (
    '00000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000002',
    'Local Wheat',
    'kg',
    3,
    140.00,
    420.00,
    now(),
    '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001',
    'Premium'
  );
