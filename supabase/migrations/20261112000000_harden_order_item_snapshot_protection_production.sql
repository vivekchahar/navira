-- Production-specific order-item snapshot protection.
-- Preflight is anchored to the verified production six-field baseline.
BEGIN;

DO $preflight$
DECLARE
  v_function oid;
  v_source text;
  v_normalized_source text;
  v_function_schema name;
  v_function_name name;
  v_return_type text;
  v_language name;
  v_owner name;
  v_security_definer boolean;
  v_function_config text[];
  v_required_column text;
  v_required_columns constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price', 'purchase_unit_id', 'variant_id', 'variant_name',
    'created_at'
  ];
  v_original_fields constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price'
  ];
  v_field text;
  v_trigger_count integer;
  v_trigger_relation oid;
  v_trigger_name name;
  v_trigger_function oid;
  v_trigger_type integer;
  v_trigger_enabled "char";
BEGIN
  IF to_regclass('public.order_items') IS NULL THEN
    RAISE EXCEPTION 'Production preflight failed: public.order_items is missing';
  END IF;

  FOREACH v_required_column IN ARRAY v_required_columns LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'order_items'
        AND column_name = v_required_column
    ) THEN
      RAISE EXCEPTION 'Production preflight failed: public.order_items.% is missing',
        v_required_column;
    END IF;
  END LOOP;

  v_function := to_regprocedure('public.prevent_order_item_snapshot_changes()');
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'Production preflight failed: snapshot function is missing';
  END IF;

  SELECT
    functions.prosrc,
    functions.pronamespace::regnamespace,
    functions.proname,
    pg_get_function_result(functions.oid),
    languages.lanname,
    pg_get_userbyid(functions.proowner),
    functions.prosecdef,
    functions.proconfig
  INTO
    v_source,
    v_function_schema,
    v_function_name,
    v_return_type,
    v_language,
    v_owner,
    v_security_definer,
    v_function_config
  FROM pg_proc AS functions
  JOIN pg_language AS languages ON languages.oid = functions.prolang
  WHERE functions.oid = v_function;

  IF v_function_schema <> 'public'
     OR v_function_name <> 'prevent_order_item_snapshot_changes' THEN
    RAISE EXCEPTION 'Production preflight failed: function identity mismatch'
      USING DETAIL = format(
        'actual schema=%s name=%s; expected public.prevent_order_item_snapshot_changes()',
        v_function_schema, v_function_name
      );
  END IF;

  IF v_return_type <> 'trigger' OR v_language <> 'plpgsql' THEN
    RAISE EXCEPTION 'Production preflight failed: function signature/language mismatch'
      USING DETAIL = format(
        'actual return_type=%s language=%s; expected trigger/plpgsql',
        v_return_type, v_language
      );
  END IF;

  IF v_owner <> 'postgres' THEN
    RAISE EXCEPTION 'Production preflight failed: function owner mismatch'
      USING DETAIL = format('actual owner=%s; expected postgres', v_owner);
  END IF;

  IF v_security_definer THEN
    RAISE EXCEPTION 'Production preflight failed: SECURITY DEFINER is unexpected'
      USING DETAIL = 'Expected SECURITY INVOKER (prosecdef=false)';
  END IF;

  IF v_function_config IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[] THEN
    RAISE EXCEPTION 'Production preflight failed: function search_path mismatch'
      USING DETAIL = format(
        'actual proconfig=%s; expected {search_path=public, pg_temp}',
        coalesce(v_function_config::text, 'NULL')
      );
  END IF;

  v_normalized_source := regexp_replace(
    lower(replace(replace(v_source, chr(13), ''), chr(10), ' ')),
    '\s+',
    '',
    'g'
  );

  FOREACH v_field IN ARRAY v_original_fields LOOP
    IF position(
      format('new.%sisdistinctfromold.%s', v_field, v_field)
      IN v_normalized_source
    ) = 0 THEN
      RAISE EXCEPTION 'Production preflight failed: original comparison for % is missing',
        v_field;
    END IF;
  END LOOP;

  IF regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') <> 6
     OR position('new.purchase_unit_idisdistinctfromold.purchase_unit_id' IN v_normalized_source) > 0
     OR position('new.variant_idisdistinctfromold.variant_id' IN v_normalized_source) > 0
     OR position('new.variant_nameisdistinctfromold.variant_name' IN v_normalized_source) > 0 THEN
    RAISE EXCEPTION 'Production preflight failed: function is not the exact six-field baseline'
      USING DETAIL = 'Expected exactly six comparisons and no purchase-unit or variant comparisons';
  END IF;

  IF regexp_count(v_normalized_source, 'raiseexception') <> 1
     OR position('raiseexception''orderitemsnapshotsareimmutable''' IN v_normalized_source) = 0
     OR position('usingerrcode' IN v_normalized_source) > 0 THEN
    RAISE EXCEPTION 'Production preflight failed: exception behavior differs from the baseline'
      USING DETAIL = 'Expected one default-P0001 exception with message "Order item snapshots are immutable"';
  END IF;

  SELECT count(*)
  INTO v_trigger_count
  FROM pg_trigger AS triggers
  WHERE triggers.tgrelid = 'public.order_items'::regclass
    AND triggers.tgname = 'order_items_prevent_snapshot_changes'
    AND NOT triggers.tgisinternal;

  IF v_trigger_count <> 1 THEN
    RAISE EXCEPTION 'Production preflight failed: trigger count mismatch'
      USING DETAIL = format('actual count=%s; expected exactly one', v_trigger_count);
  END IF;

  SELECT
    triggers.tgrelid,
    triggers.tgname,
    triggers.tgfoid,
    triggers.tgtype,
    triggers.tgenabled
  INTO
    v_trigger_relation,
    v_trigger_name,
    v_trigger_function,
    v_trigger_type,
    v_trigger_enabled
  FROM pg_trigger AS triggers
  WHERE triggers.tgrelid = 'public.order_items'::regclass
    AND triggers.tgname = 'order_items_prevent_snapshot_changes'
    AND NOT triggers.tgisinternal
    AND triggers.tgqual IS NULL;

  IF v_trigger_relation IS NULL THEN
    RAISE EXCEPTION 'Production preflight failed: trigger has an unexpected WHEN condition'
      USING DETAIL = 'Expected tgqual IS NULL (no WHEN condition)';
  END IF;

  IF v_trigger_relation <> 'public.order_items'::regclass
     OR v_trigger_name <> 'order_items_prevent_snapshot_changes' THEN
    RAISE EXCEPTION 'Production preflight failed: trigger relation/name mismatch'
      USING DETAIL = format(
        'actual relation=%s name=%s; expected public.order_items/order_items_prevent_snapshot_changes',
        v_trigger_relation, v_trigger_name
      );
  END IF;

  IF v_trigger_function <> v_function THEN
    RAISE EXCEPTION 'Production preflight failed: trigger function mismatch'
      USING DETAIL = format(
        'actual tgfoid=%s; expected %s (public.prevent_order_item_snapshot_changes())',
        v_trigger_function, v_function
      );
  END IF;

  IF (v_trigger_type & 2) <> 2
     OR (v_trigger_type & 16) <> 16
     OR (v_trigger_type & 1) <> 1
     OR (v_trigger_type & 60) <> 16
     OR v_trigger_enabled <> 'O' THEN
    RAISE EXCEPTION 'Production preflight failed: trigger timing/event/row/enabled state mismatch'
      USING DETAIL = format(
        'actual tgtype=%s tgenabled=%s; expected BEFORE UPDATE FOR EACH ROW, event mask 16, enabled O',
        v_trigger_type, v_trigger_enabled
      );
  END IF;
END;
$preflight$;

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
     OR NEW.unit_price IS DISTINCT FROM OLD.unit_price
     OR NEW.purchase_unit_id IS DISTINCT FROM OLD.purchase_unit_id
     OR NEW.variant_id IS DISTINCT FROM OLD.variant_id
     OR NEW.variant_name IS DISTINCT FROM OLD.variant_name THEN
    RAISE EXCEPTION 'Order item snapshots are immutable';
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.prevent_order_item_snapshot_changes() OWNER TO postgres;

DO $postflight$
DECLARE
  v_owner name;
  v_security_definer boolean;
  v_function_config text[];
  v_source text;
  v_normalized_source text;
BEGIN
  SELECT
    pg_get_userbyid(functions.proowner),
    functions.prosecdef,
    functions.proconfig,
    functions.prosrc
  INTO v_owner, v_security_definer, v_function_config, v_source
  FROM pg_proc AS functions
  WHERE functions.oid = to_regprocedure('public.prevent_order_item_snapshot_changes()');

  IF v_owner <> 'postgres'
     OR v_security_definer
     OR v_function_config IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[] THEN
    RAISE EXCEPTION 'Production postflight failed: function security/owner configuration changed'
      USING DETAIL = format(
        'actual owner=%s prosecdef=%s proconfig=%s',
        v_owner, v_security_definer, coalesce(v_function_config::text, 'NULL')
      );
  END IF;

  v_normalized_source := regexp_replace(
    lower(replace(replace(v_source, chr(13), ''), chr(10), ' ')),
    '\s+',
    '',
    'g'
  );

  IF regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') <> 9
     OR position('raiseexception''orderitemsnapshotsareimmutable''' IN v_normalized_source) = 0
     OR position('usingerrcode' IN v_normalized_source) > 0 THEN
    RAISE EXCEPTION 'Production postflight failed: nine-field P0001 function was not installed';
  END IF;
END;
$postflight$;

COMMIT;
