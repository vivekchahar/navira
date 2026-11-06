-- Historical order snapshot protection.
-- This migration does not alter rows, foreign keys, or deletion behavior.
BEGIN;

DO $preflight$
DECLARE
  v_function oid;
  v_source text;
  v_column text;
  v_required_columns constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price', 'purchase_unit_id', 'variant_id', 'variant_name'
  ];
  v_trigger_count integer;
  v_trigger_relation oid;
  v_trigger_name name;
  v_trigger_function oid;
  v_trigger_type integer;
  v_trigger_enabled "char";
  v_trigger_qual text;
  v_trigger_condition text;
  v_function_schema name;
  v_function_name name;
  v_security_definer boolean;
  v_function_config text[];
  v_normalized_source text;
  v_has_errcode boolean;
  v_raise_count integer;
  v_message_count integer;
  v_errcode_count integer;
  v_has_using_errcode boolean;
  v_has_all_fields boolean;
  v_has_message boolean;
BEGIN
  IF to_regclass('public.order_items') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.order_items is missing';
  END IF;

  FOREACH v_column IN ARRAY v_required_columns LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'order_items'
        AND column_name = v_column
    ) THEN
      RAISE EXCEPTION 'Preflight failed: public.order_items.% is missing', v_column;
    END IF;
  END LOOP;

  v_function := to_regprocedure('public.prevent_order_item_snapshot_changes()');
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.prevent_order_item_snapshot_changes() is missing';
  END IF;

  SELECT
    functions.prosrc,
    functions.prosecdef,
    functions.proconfig,
    functions.pronamespace::regnamespace,
    functions.proname
  INTO
    v_source,
    v_security_definer,
    v_function_config,
    v_function_schema,
    v_function_name
  FROM pg_proc AS functions
  WHERE functions.oid = v_function;

  IF v_function_schema <> 'public' OR v_function_name <> 'prevent_order_item_snapshot_changes' THEN
    RAISE EXCEPTION 'Preflight failed: function identity mismatch'
      USING DETAIL = format(
        'actual schema=%s name=%s oid=%s; expected schema=public name=prevent_order_item_snapshot_changes oid=%s',
        v_function_schema, v_function_name, v_function, v_function
      );
  END IF;

  v_normalized_source := regexp_replace(
    lower(replace(replace(v_source, chr(13), ''), chr(10), ' ')),
    '\s+',
    '',
    'g'
  );
  v_has_all_fields :=
    position('new.order_idisdistinctfromold.order_id' in v_normalized_source) > 0
    AND position('new.product_idisdistinctfromold.product_id' in v_normalized_source) > 0
    AND position('new.product_nameisdistinctfromold.product_name' in v_normalized_source) > 0
    AND position('new.product_unitisdistinctfromold.product_unit' in v_normalized_source) > 0
    AND position('new.quantityisdistinctfromold.quantity' in v_normalized_source) > 0
    AND position('new.unit_priceisdistinctfromold.unit_price' in v_normalized_source) > 0
    AND position('new.purchase_unit_idisdistinctfromold.purchase_unit_id' in v_normalized_source) > 0
    AND position('new.variant_idisdistinctfromold.variant_id' in v_normalized_source) > 0
    AND position('new.variant_nameisdistinctfromold.variant_name' in v_normalized_source) > 0;
  v_has_message := position(
    'raiseexception''orderitemsnapshotdataisimmutableaftercreation'''
    in v_normalized_source
  ) > 0;
  v_has_using_errcode := position('usingerrcode' in v_normalized_source) > 0;
  v_has_errcode := position('usingerrcode=''23000''' in v_normalized_source) > 0;
  v_raise_count := regexp_count(v_normalized_source, 'raiseexception');
  v_message_count := regexp_count(
    v_normalized_source,
    'raiseexception''orderitemsnapshotdataisimmutableaftercreation'''
  );
  v_errcode_count := regexp_count(v_normalized_source, 'usingerrcode');

  IF NOT v_has_all_fields OR NOT v_has_message
     OR (v_has_using_errcode AND NOT v_has_errcode)
     OR v_raise_count <> 1
     OR v_message_count <> 1
     OR v_errcode_count > 1 THEN
    RAISE EXCEPTION 'Preflight failed: existing snapshot function behavior is not one of the audited states'
      USING DETAIL = format(
        'normalized body has_all_fields=%s has_message=%s has_23000=%s',
        v_has_all_fields, v_has_message, v_has_errcode
      );
  END IF;

  IF NOT v_security_definer THEN
    RAISE EXCEPTION 'Preflight failed: function SECURITY DEFINER mismatch'
      USING DETAIL = format('actual prosecdef=%s; expected true', v_security_definer);
  END IF;

  IF NOT coalesce(v_function_config @> ARRAY['search_path=pg_catalog, pg_temp'], false) THEN
    RAISE EXCEPTION 'Preflight failed: function search_path mismatch'
      USING DETAIL = format(
        'actual proconfig=%s; expected entry search_path=pg_catalog, pg_temp',
        coalesce(v_function_config::text, 'NULL')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc AS functions
    JOIN pg_language AS languages ON languages.oid = functions.prolang
    WHERE functions.oid = v_function
      AND languages.lanname = 'plpgsql'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: function language mismatch'
      USING DETAIL = 'Expected language plpgsql';
  END IF;

  SELECT count(*)
  INTO v_trigger_count
  FROM pg_trigger
  WHERE tgrelid = 'public.order_items'::regclass
    AND tgname = 'order_items_prevent_snapshot_changes'
    AND NOT tgisinternal;

  IF v_trigger_count <> 1 THEN
    RAISE EXCEPTION 'Preflight failed: trigger count mismatch'
      USING DETAIL = format(
        'actual count=%s; expected exactly one trigger named order_items_prevent_snapshot_changes on public.order_items',
        v_trigger_count
      );
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.order_items'::regclass
      AND tgname = 'order_item_snapshot_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Preflight failed: unexpected legacy order_item_snapshot_guard exists';
  END IF;

  SELECT
    triggers.tgrelid,
    triggers.tgname,
    triggers.tgfoid,
    triggers.tgtype,
    triggers.tgenabled,
    pg_get_expr(triggers.tgqual, triggers.tgrelid),
    regexp_replace(
      lower(pg_get_expr(triggers.tgqual, triggers.tgrelid)),
      '[^a-z0-9_.]',
      '',
      'g'
    )
  INTO
    v_trigger_relation,
    v_trigger_name,
    v_trigger_function,
    v_trigger_type,
    v_trigger_enabled,
    v_trigger_qual,
    v_trigger_condition
  FROM pg_trigger AS triggers
  WHERE triggers.tgrelid = 'public.order_items'::regclass
    AND triggers.tgname = 'order_items_prevent_snapshot_changes'
    AND NOT triggers.tgisinternal;

  IF v_trigger_relation <> 'public.order_items'::regclass THEN
    RAISE EXCEPTION 'Preflight failed: trigger relation mismatch'
      USING DETAIL = format(
        'actual tgrelid=%s; expected %s',
        v_trigger_relation, 'public.order_items'::regclass
      );
  END IF;

  IF v_trigger_name <> 'order_items_prevent_snapshot_changes' THEN
    RAISE EXCEPTION 'Preflight failed: trigger name mismatch'
      USING DETAIL = format(
        'actual tgname=%s; expected order_items_prevent_snapshot_changes',
        v_trigger_name
      );
  END IF;

  IF v_trigger_function <> v_function THEN
    RAISE EXCEPTION 'Preflight failed: trigger function mismatch'
      USING DETAIL = format(
        'actual tgfoid=%s; expected oid=%s (public.prevent_order_item_snapshot_changes())',
        v_trigger_function, v_function
      );
  END IF;

  IF (v_trigger_type & 2) <> 2 THEN
    RAISE EXCEPTION 'Preflight failed: trigger is not BEFORE'
      USING DETAIL = format('actual tgtype=%s; expected BEFORE bit 2 to be set', v_trigger_type);
  END IF;

  IF (v_trigger_type & 16) <> 16 THEN
    RAISE EXCEPTION 'Preflight failed: trigger is not UPDATE'
      USING DETAIL = format('actual tgtype=%s; expected UPDATE bit 16 to be set', v_trigger_type);
  END IF;

  IF (v_trigger_type & 1) <> 1 THEN
    RAISE EXCEPTION 'Preflight failed: trigger is not FOR EACH ROW'
      USING DETAIL = format('actual tgtype=%s; expected ROW bit 1 to be set', v_trigger_type);
  END IF;

  IF (v_trigger_type & 60) <> 16 THEN
    RAISE EXCEPTION 'Preflight failed: trigger has unexpected event or timing bits'
      USING DETAIL = format(
        'actual tgtype=%s; expected event bits INSERT=4, DELETE=8, UPDATE=16, TRUNCATE=32 to equal UPDATE only (16)',
        v_trigger_type
      );
  END IF;

  IF v_trigger_enabled <> 'O' THEN
    RAISE EXCEPTION 'Preflight failed: trigger enabled state mismatch'
      USING DETAIL = format('actual tgenabled=%s; expected O', v_trigger_enabled);
  END IF;

  IF v_trigger_condition <> 'order_idisnotnull' THEN
    RAISE EXCEPTION 'Preflight failed: trigger WHEN condition mismatch'
      USING DETAIL = format(
        'actual tgqual=%s; actual normalized=%s; expected normalized=order_idisnotnull',
        coalesce(v_trigger_qual, 'NULL'), coalesce(v_trigger_condition, 'NULL')
      );
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.product_name IS DISTINCT FROM OLD.product_name
     OR NEW.product_unit IS DISTINCT FROM OLD.product_unit
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price IS DISTINCT FROM OLD.unit_price
     OR NEW.purchase_unit_id IS DISTINCT FROM OLD.purchase_unit_id
     OR NEW.variant_id IS DISTINCT FROM OLD.variant_id
     OR NEW.variant_name IS DISTINCT FROM OLD.variant_name THEN
    RAISE EXCEPTION 'Order item snapshot data is immutable after creation'
      USING ERRCODE = '23000';
  END IF;

  RETURN NEW;
END;
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
