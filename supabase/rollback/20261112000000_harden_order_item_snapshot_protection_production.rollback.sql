-- Production-specific rollback for the six-field snapshot baseline.
BEGIN;

DO $preflight$
DECLARE
  v_function oid;
  v_source text;
  v_normalized_source text;
  v_owner name;
  v_security_definer boolean;
  v_function_config text[];
  v_has_original_fields boolean;
  v_has_variant_fields boolean;
  v_trigger_count integer;
  v_trigger_function oid;
  v_trigger_type integer;
  v_trigger_enabled "char";
BEGIN
  IF to_regclass('public.order_items') IS NULL THEN
    RAISE EXCEPTION 'Production rollback preflight failed: public.order_items is missing';
  END IF;

  v_function := to_regprocedure('public.prevent_order_item_snapshot_changes()');
  IF v_function IS NULL THEN
    RAISE EXCEPTION 'Production rollback preflight failed: snapshot function is missing';
  END IF;

  SELECT
    functions.prosrc,
    pg_get_userbyid(functions.proowner),
    functions.prosecdef,
    functions.proconfig
  INTO v_source, v_owner, v_security_definer, v_function_config
  FROM pg_proc AS functions
  WHERE functions.oid = v_function;

  IF v_owner <> 'postgres'
     OR v_security_definer
     OR v_function_config IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[] THEN
    RAISE EXCEPTION 'Production rollback preflight failed: function security/owner configuration mismatch'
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

  v_has_original_fields :=
    position('new.order_idisdistinctfromold.order_id' in v_normalized_source) > 0
    AND position('new.product_idisdistinctfromold.product_id' in v_normalized_source) > 0
    AND position('new.product_nameisdistinctfromold.product_name' in v_normalized_source) > 0
    AND position('new.product_unitisdistinctfromold.product_unit' in v_normalized_source) > 0
    AND position('new.quantityisdistinctfromold.quantity' in v_normalized_source) > 0
    AND position('new.unit_priceisdistinctfromold.unit_price' in v_normalized_source) > 0;
  v_has_variant_fields :=
    position('new.purchase_unit_idisdistinctfromold.purchase_unit_id' in v_normalized_source) > 0
    AND position('new.variant_idisdistinctfromold.variant_id' in v_normalized_source) > 0
    AND position('new.variant_nameisdistinctfromold.variant_name' in v_normalized_source) > 0;

  IF regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') NOT IN (6, 9)
     OR (regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') = 6
         AND (NOT v_has_original_fields OR v_has_variant_fields))
     OR (regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') = 9
         AND NOT (v_has_original_fields AND v_has_variant_fields))
     OR position('raiseexception''orderitemsnapshotsareimmutable''' IN v_normalized_source) = 0 THEN
    RAISE EXCEPTION 'Production rollback preflight failed: function is neither the exact six-field baseline nor the exact nine-field target'
      USING DETAIL = format(
        'comparison_count=%s has_exact_message=%s has_using_errcode=%s',
        regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)'),
        position('raiseexception''orderitemsnapshotsareimmutable''' IN v_normalized_source) > 0,
        position('usingerrcode' IN v_normalized_source) > 0
      );
  END IF;

  SELECT count(*)
  INTO v_trigger_count
  FROM pg_trigger AS triggers
  WHERE triggers.tgrelid = 'public.order_items'::regclass
    AND triggers.tgname = 'order_items_prevent_snapshot_changes'
    AND NOT triggers.tgisinternal
    AND triggers.tgqual IS NULL;

  IF v_trigger_count <> 1 THEN
    RAISE EXCEPTION 'Production rollback preflight failed: expected exactly one matching trigger with no WHEN condition';
  END IF;

  SELECT triggers.tgfoid, triggers.tgtype, triggers.tgenabled
  INTO v_trigger_function, v_trigger_type, v_trigger_enabled
  FROM pg_trigger AS triggers
  WHERE triggers.tgrelid = 'public.order_items'::regclass
    AND triggers.tgname = 'order_items_prevent_snapshot_changes'
    AND NOT triggers.tgisinternal
    AND triggers.tgqual IS NULL;

  IF v_trigger_function <> v_function
     OR (v_trigger_type & 2) <> 2
     OR (v_trigger_type & 16) <> 16
     OR (v_trigger_type & 1) <> 1
     OR (v_trigger_type & 60) <> 16
     OR v_trigger_enabled <> 'O' THEN
    RAISE EXCEPTION 'Production rollback preflight failed: expected unchanged BEFORE UPDATE row trigger with no WHEN condition';
  END IF;
END;
$preflight$;

DO $rollback$
DECLARE
  v_source text;
  v_normalized_source text;
BEGIN
  SELECT prosrc
  INTO v_source
  FROM pg_proc
  WHERE oid = to_regprocedure('public.prevent_order_item_snapshot_changes()');

  v_normalized_source := regexp_replace(
    lower(replace(replace(v_source, chr(13), ''), chr(10), ' ')),
    '\s+',
    '',
    'g'
  );

  IF regexp_count(v_normalized_source, 'new\.[a-z_]+isdistinctfromold\.[a-z_]+(or|then)') = 9 THEN
    EXECUTE $function$
      CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_changes()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path TO 'public', 'pg_temp'
      AS $body$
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
      $body$;
    $function$;

    ALTER FUNCTION public.prevent_order_item_snapshot_changes() OWNER TO postgres;
    RAISE NOTICE 'Production rollback applied: restored six-field baseline';
  ELSE
    RAISE NOTICE 'Production rollback already applied: six-field baseline remains active';
  END IF;
END;
$rollback$;

COMMIT;
