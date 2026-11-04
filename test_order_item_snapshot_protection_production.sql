-- LOCAL DATABASE ONLY. Production-specific trigger/function behavior test.
-- Run with: psql -v ON_ERROR_STOP=1 -v test_mode=forward|rollback -f this_file.sql
\set ON_ERROR_STOP on

\if :{?test_mode}
\else
  SELECT 1 / 0 AS missing_test_mode;
\endif

\set test_mode_literal :test_mode
SELECT (:'test_mode_literal' = 'forward') AS is_forward,
       (:'test_mode_literal' = 'rollback') AS is_rollback,
       (:'test_mode_literal' IN ('forward', 'rollback')) AS valid_mode
\gset

SELECT CASE WHEN :'valid_mode'::boolean THEN 1 ELSE 1 / 0 END AS valid_test_mode;

\if :is_forward
  \set expected_field_count 9
\elif :is_rollback
  \set expected_field_count 6
\endif

SELECT set_config('navira.test_expected_sqlstate', 'P0001', false),
       set_config('navira.test_expected_field_count', :'expected_field_count', false);

DROP TABLE IF EXISTS pg_temp.snapshot_test_failures;
CREATE TEMP TABLE snapshot_test_failures (failure text NOT NULL)
ON COMMIT PRESERVE ROWS;

BEGIN;

DO $test$
DECLARE
  v_function oid := to_regprocedure('public.prevent_order_item_snapshot_changes()');
  v_item_id uuid;
  v_field text;
  v_current_text text;
  v_replacement_text text;
  v_current_uuid uuid;
  v_replacement_uuid uuid;
  v_current_numeric numeric;
  v_replacement_numeric numeric;
  v_sqlstate text;
  v_error text;
  v_rows integer;
  v_original_created_at timestamptz;
  v_updated_created_at timestamptz;
  v_security_definer boolean;
  v_function_config text[];
  v_trigger_type integer;
  v_trigger_enabled "char";
  v_trigger_function oid;
  v_trigger_qual text;
  v_expected_sqlstate text := current_setting('navira.test_expected_sqlstate');
  v_expected_field_count integer := current_setting('navira.test_expected_field_count')::integer;
  v_protected_fields constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price', 'purchase_unit_id', 'variant_id', 'variant_name'
  ];
  v_original_fields constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price'
  ];
  v_fields constant text[] := ARRAY[
    'order_id', 'product_id', 'product_name', 'product_unit', 'quantity',
    'unit_price', 'purchase_unit_id', 'variant_id', 'variant_name'
  ];
BEGIN
  IF v_function IS NULL THEN
    INSERT INTO snapshot_test_failures VALUES ('snapshot function is missing');
    RETURN;
  END IF;

  SELECT prosecdef, proconfig
  INTO v_security_definer, v_function_config
  FROM pg_proc
  WHERE oid = v_function;

  IF v_security_definer IS DISTINCT FROM false THEN
    INSERT INTO snapshot_test_failures VALUES ('function is not SECURITY INVOKER');
  END IF;
  IF v_function_config IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[] THEN
    INSERT INTO snapshot_test_failures VALUES ('function search_path is unexpected');
  END IF;

  SELECT tgtype, tgenabled, tgfoid, pg_get_expr(tgqual, tgrelid)
  INTO v_trigger_type, v_trigger_enabled, v_trigger_function, v_trigger_qual
  FROM pg_trigger
  WHERE tgrelid = 'public.order_items'::regclass
    AND tgname = 'order_items_prevent_snapshot_changes'
    AND NOT tgisinternal;

  IF v_trigger_function <> v_function
     OR (v_trigger_type & 2) <> 2
     OR (v_trigger_type & 16) <> 16
     OR (v_trigger_type & 1) <> 1
     OR (v_trigger_type & 60) <> 16
     OR v_trigger_enabled <> 'O'
     OR v_trigger_qual IS NOT NULL THEN
    INSERT INTO snapshot_test_failures
    VALUES ('trigger definition/state is unexpected');
  END IF;

  SELECT id, created_at
  INTO v_item_id, v_original_created_at
  FROM public.order_items
  WHERE order_id IS NOT NULL
  ORDER BY id
  LIMIT 1;

  IF v_item_id IS NULL THEN
    INSERT INTO snapshot_test_failures VALUES ('no safe existing order_items row found');
    RETURN;
  END IF;

  UPDATE public.order_items
  SET created_at = v_original_created_at + interval '1 second'
  WHERE id = v_item_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  SELECT created_at INTO v_updated_created_at
  FROM public.order_items WHERE id = v_item_id;
  IF v_rows <> 1
     OR v_updated_created_at IS DISTINCT FROM v_original_created_at + interval '1 second' THEN
    INSERT INTO snapshot_test_failures VALUES ('created_at update was not retained');
  ELSE
    RAISE NOTICE 'PASS: created_at remains editable';
  END IF;

  FOREACH v_field IN ARRAY v_fields LOOP
    BEGIN
      IF v_field IN ('order_id', 'product_id') THEN
        EXECUTE format(
          'SELECT %I FROM public.order_items WHERE id = $1',
          v_field
        )
        INTO v_current_uuid
        USING v_item_id;

        LOOP
          v_replacement_uuid := gen_random_uuid();
          EXIT WHEN v_replacement_uuid IS DISTINCT FROM v_current_uuid;
        END LOOP;

        EXECUTE format(
          'UPDATE public.order_items SET %I = $1 WHERE id = $2',
          v_field
        )
        USING v_replacement_uuid, v_item_id;
      ELSIF v_field IN ('purchase_unit_id', 'variant_id') THEN
        EXECUTE format(
          'SELECT %I FROM public.order_items WHERE id = $1',
          v_field
        )
        INTO v_current_uuid
        USING v_item_id;

        IF v_current_uuid IS NULL THEN
          v_replacement_uuid := gen_random_uuid();
        ELSE
          v_replacement_uuid := NULL;
        END IF;

        EXECUTE format(
          'UPDATE public.order_items SET %I = $1 WHERE id = $2',
          v_field
        )
        USING v_replacement_uuid, v_item_id;
      ELSIF v_field IN ('product_name', 'product_unit', 'variant_name') THEN
        EXECUTE format(
          'SELECT %I FROM public.order_items WHERE id = $1',
          v_field
        )
        INTO v_current_text
        USING v_item_id;

        IF v_current_text IS NULL THEN
          v_replacement_text := 'Production Test ' || v_field;
        ELSE
          v_replacement_text := v_current_text || ' (production test)';
        END IF;

        IF v_replacement_text IS NOT DISTINCT FROM v_current_text THEN
          INSERT INTO snapshot_test_failures
          VALUES (format('%s replacement was not different from its current value', v_field));
          CONTINUE;
        END IF;

        EXECUTE format(
          'UPDATE public.order_items SET %I = $1 WHERE id = $2',
          v_field
        )
        USING v_replacement_text, v_item_id;
      ELSIF v_field IN ('quantity', 'unit_price') THEN
        EXECUTE format(
          'SELECT %I FROM public.order_items WHERE id = $1',
          v_field
        )
        INTO v_current_numeric
        USING v_item_id;

        IF v_current_numeric IS NULL THEN
          v_replacement_numeric := 1;
        ELSIF v_current_numeric IS DISTINCT FROM 1 THEN
          v_replacement_numeric := 1;
        ELSE
          v_replacement_numeric := 2;
        END IF;

        IF v_replacement_numeric IS NOT DISTINCT FROM v_current_numeric THEN
          INSERT INTO snapshot_test_failures
          VALUES (format('%s replacement was not different from its current value', v_field));
          CONTINUE;
        END IF;

        EXECUTE format(
          'UPDATE public.order_items SET %I = $1 WHERE id = $2',
          v_field
        )
        USING v_replacement_numeric, v_item_id;
      ELSE
        RAISE EXCEPTION 'Unexpected protected field: %', v_field;
      END IF;

      IF v_field = ANY(v_original_fields)
         OR v_expected_field_count = 9 THEN
        INSERT INTO snapshot_test_failures
        VALUES (format('%s update was accepted but should be rejected', v_field));
      ELSE
        RAISE NOTICE 'PASS: % remains editable in rollback mode', v_field;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS
        v_sqlstate = RETURNED_SQLSTATE,
        v_error = MESSAGE_TEXT;
      IF v_field = ANY(v_original_fields)
         OR v_expected_field_count = 9 THEN
        IF v_sqlstate <> v_expected_sqlstate
           OR v_error <> 'Order item snapshots are immutable' THEN
          INSERT INTO snapshot_test_failures
          VALUES (format(
            '%s returned SQLSTATE %s/message "%s"; expected P0001/exact production message',
            v_field, v_sqlstate, v_error
          ));
        ELSE
          RAISE NOTICE 'PASS: % rejected with SQLSTATE P0001', v_field;
        END IF;
      ELSE
        INSERT INTO snapshot_test_failures
        VALUES (format('%s was rejected but should be editable: %s', v_field, v_error));
      END IF;
    END;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.order_items'::regclass
      AND NOT tgisinternal
      AND (tgtype & 8) = 8
  ) THEN
    INSERT INTO snapshot_test_failures VALUES ('unexpected DELETE trigger exists');
  END IF;
END;
$test$;

DO $null_order_id_test$
BEGIN
  CREATE TEMP TABLE snapshot_null_order_item (
    id integer PRIMARY KEY,
    order_id uuid,
    product_id uuid,
    product_name text,
    product_unit text,
    quantity numeric,
    unit_price numeric,
    purchase_unit_id uuid,
    variant_id uuid,
    variant_name text,
    mutable_value numeric
  ) ON COMMIT DROP;

  CREATE TRIGGER order_items_prevent_snapshot_changes
  BEFORE UPDATE ON snapshot_null_order_item
  FOR EACH ROW
  WHEN (OLD.order_id IS NOT NULL)
  EXECUTE FUNCTION public.prevent_order_item_snapshot_changes();

  INSERT INTO snapshot_null_order_item (
    id, order_id, product_id, product_name, product_unit, quantity,
    unit_price, purchase_unit_id, variant_id, variant_name, mutable_value
  )
  VALUES (1, NULL, gen_random_uuid(), 'Original', 'unit', 1, 1, NULL, NULL, NULL, 10);
  UPDATE snapshot_null_order_item
  SET product_name = 'Changed', mutable_value = 11
  WHERE id = 1;

  IF EXISTS (
    SELECT 1 FROM snapshot_null_order_item
    WHERE id = 1 AND order_id IS NULL
      AND product_name = 'Changed' AND mutable_value = 11
  ) THEN
    RAISE NOTICE 'PASS: NULL order_id bypasses the production trigger condition';
  ELSE
    INSERT INTO snapshot_test_failures VALUES ('NULL order_id behavior changed');
  END IF;
END;
$null_order_id_test$;

DO $nullable_uuid_test$
DECLARE
  v_field text;
  v_fixture_id integer;
  v_current_uuid uuid;
  v_replacement_uuid uuid;
  v_sqlstate text;
  v_error text;
  v_is_protected boolean;
  v_expected_sqlstate text := current_setting('navira.test_expected_sqlstate');
  v_expected_field_count integer := current_setting('navira.test_expected_field_count')::integer;
  v_nullable_fields constant text[] := ARRAY['purchase_unit_id', 'variant_id'];
BEGIN
  CREATE TEMP TABLE snapshot_nullable_order_items (
    id integer PRIMARY KEY,
    order_id uuid NOT NULL,
    product_id uuid,
    product_name text,
    product_unit text,
    quantity numeric,
    unit_price numeric,
    purchase_unit_id uuid,
    variant_id uuid,
    variant_name text
  ) ON COMMIT DROP;

  CREATE TRIGGER order_items_prevent_snapshot_changes
  BEFORE UPDATE ON snapshot_nullable_order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_order_item_snapshot_changes();

  INSERT INTO snapshot_nullable_order_items (
    id, order_id, product_id, product_name, product_unit, quantity,
    unit_price, purchase_unit_id, variant_id, variant_name
  )
  VALUES
    (1, gen_random_uuid(), gen_random_uuid(), 'Original 1', 'unit', 1, 1,
     NULL, NULL, 'Variant 1'),
    (2, gen_random_uuid(), gen_random_uuid(), 'Original 2', 'unit', 1, 1,
     gen_random_uuid(), gen_random_uuid(), 'Variant 2');

  FOREACH v_field IN ARRAY v_nullable_fields LOOP
    FOREACH v_fixture_id IN ARRAY ARRAY[1, 2] LOOP
      EXECUTE format(
        'SELECT %I FROM snapshot_nullable_order_items WHERE id = $1',
        v_field
      )
      INTO v_current_uuid
      USING v_fixture_id;

      IF v_fixture_id = 1 THEN
        IF v_current_uuid IS NOT NULL THEN
          INSERT INTO snapshot_test_failures
          VALUES (format('%s fixture did not start NULL', v_field));
          CONTINUE;
        END IF;
        v_replacement_uuid := gen_random_uuid();
      ELSE
        IF v_current_uuid IS NULL THEN
          INSERT INTO snapshot_test_failures
          VALUES (format('%s fixture did not start non-NULL', v_field));
          CONTINUE;
        END IF;
        v_replacement_uuid := NULL;
      END IF;

      IF v_replacement_uuid IS NOT DISTINCT FROM v_current_uuid THEN
        INSERT INTO snapshot_test_failures
        VALUES (format('%s nullable replacement was not different from its current value', v_field));
        CONTINUE;
      END IF;

      v_is_protected := v_expected_field_count = 9;
      BEGIN
        EXECUTE format(
          'UPDATE snapshot_nullable_order_items SET %I = $1 WHERE id = $2',
          v_field
        )
        USING v_replacement_uuid, v_fixture_id;

        IF v_is_protected THEN
          INSERT INTO snapshot_test_failures
          VALUES (format('%s update was accepted but should be rejected', v_field));
        ELSE
          RAISE NOTICE 'PASS: % remains editable in rollback mode', v_field;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS
          v_sqlstate = RETURNED_SQLSTATE,
          v_error = MESSAGE_TEXT;
        IF v_is_protected THEN
          IF v_sqlstate <> v_expected_sqlstate
             OR v_error <> 'Order item snapshots are immutable' THEN
            INSERT INTO snapshot_test_failures
            VALUES (format(
              '%s returned SQLSTATE %s/message "%s"; expected P0001/exact production message',
              v_field, v_sqlstate, v_error
            ));
          ELSE
            RAISE NOTICE 'PASS: % rejected with SQLSTATE P0001', v_field;
          END IF;
        ELSE
          INSERT INTO snapshot_test_failures
          VALUES (format('%s was rejected but should be editable: %s', v_field, v_error));
        END IF;
      END;
    END LOOP;
  END LOOP;
END;
$nullable_uuid_test$;

SELECT failure AS test_failure FROM snapshot_test_failures ORDER BY failure;
SELECT count(*) AS failure_count FROM snapshot_test_failures
\gset
ROLLBACK;

SELECT (:'failure_count'::integer = 0) AS test_passed
\gset
\if :test_passed
  \echo PASS: production snapshot protection test completed in :test_mode mode
\else
  \echo FAIL: production snapshot protection test failed in :test_mode mode
  SELECT 1 / 0 AS regression_test_failed;
\endif
