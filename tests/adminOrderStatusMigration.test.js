import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = await readFile(
  new URL('../supabase/migrations/20261025160500_admin_order_status_rpc.sql', import.meta.url),
  'utf8',
)
const correctedCandidate = await readFile(
  new URL('../supabase/proposals/20261025160500_admin_order_status_rpc_corrected_candidate.sql', import.meta.url),
  'utf8',
)
const transitionMigration = await readFile(
  new URL('../supabase/migrations/20261026030000_allow_admin_order_status_corrections.sql', import.meta.url),
  'utf8',
)

const updateFunction = migration.match(
  /CREATE FUNCTION public\.admin_update_order_status\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$;/i,
)

test('order status migration fails closed unless required schema and notification trigger exist', () => {
  const preflightEnd = migration.indexOf('$preflight$;')
  assert.ok(preflightEnd > 0)
  const preflight = migration.slice(0, preflightEnd)
  assert.match(preflight, /current_user IN \('anon', 'authenticated', 'authenticator', 'service_role'\)/i)
  assert.match(preflight, /'orders', 'id', 'uuid'/i)
  assert.match(preflight, /'orders', 'buyer_id', 'uuid'/i)
  assert.match(preflight, /'orders', 'order_status', 'text'/i)
  assert.match(preflight, /indisunique[\s\S]*indisvalid[\s\S]*indnkeyatts = 1/i)
  assert.match(preflight, /public\.user_notifications/i)
  assert.match(preflight, /orders_notify_buyer_on_status_change/i)
  assert.match(preflight, /prosecdef[\s\S]*search_path=public, pg_temp/i)
  assert.match(preflight, /has_table_privilege\(current_user, 'public\.orders', 'UPDATE'\)/i)
  assert.match(preflight, /has_table_privilege\(current_user, 'public\.admin_users', 'SELECT'\)/i)
  assert.match(preflight, /has_column_privilege\('authenticated', 'public\.orders', 'order_status', 'UPDATE'\)/i)
  assert.match(preflight, /v_admin_users_owner <> v_trigger_owner[\s\S]*v_admin_users_force_rls/i)
  assert.match(preflight, /v_trigger_function <> to_regprocedure\('public\.record_order_status_notification\(\)'\)/i)
  assert.match(preflight, /v_trigger_type <> 17/i)
  const correctedPreflightEnd = correctedCandidate.indexOf('$preflight$;')
  assert.ok(correctedPreflightEnd > 0)
  const correctedPreflight = correctedCandidate.slice(0, correctedPreflightEnd)
  assert.match(correctedPreflight, /OR cardinality\(v_trigger_columns\) <> 1/i)
  assert.match(correctedPreflight, /OR array_position\(v_trigger_columns, v_order_status_attnum\) IS NULL/i)
  assert.doesNotMatch(correctedPreflight, /v_trigger_columns IS DISTINCT FROM ARRAY\[v_order_status_attnum\]/i)
  assert.match(preflight, /v_trigger_enabled NOT IN \('O', 'A'\)/i)
  assert.match(preflight, /pg_get_expr\(triggers\.tgqual, triggers\.tgrelid\)/i)
  assert.match(preflight, /v_trigger_qual[\s\S]*old\.order_statusisdistinctfromnew\.order_status/i)
  assert.match(preflight, /v_trigger_function_source[\s\S]*\$expected_function\$[\s\S]*OLD\.buyer_id[\s\S]*jsonb_build_object/i)
  assert.match(migration, /Deployment ordering:[\s\S]*authoritative history[\s\S]*do not replay/i)
})

test('order status RPC authenticates admin, locks order, and derives recipient from stored order', () => {
  assert.ok(updateFunction, 'Expected admin_update_order_status to exist')
  const body = updateFunction[1]
  assert.match(migration, /RETURNS TABLE\s*\(\s*order_id uuid,\s*order_status text,\s*changed boolean\s*\)/i)
  assert.match(body, /auth\.uid\(\)\s+IS NULL/i)
  assert.match(body, /FROM public\.admin_users/i)
  assert.match(body, /WHERE admins\.user_id = auth\.uid\(\)/i)
  assert.match(body, /FROM public\.orders AS orders[\s\S]*FOR UPDATE/i)
  assert.match(body, /SELECT orders\.buyer_id, orders\.order_status/i)
  assert.doesNotMatch(body, /p_buyer_id|p_recipient_id/i)
})

test('RPC validates known statuses, preserves terminal states, and treats repeat status as no-op', () => {
  assert.ok(updateFunction)
  const body = updateFunction[1]
  for (const status of ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled']) {
    assert.match(body, new RegExp(`'${status}'`))
  }
  assert.match(body, /v_current_status = p_status[\s\S]*changed := false[\s\S]*RETURN NEXT/i)
  assert.match(body, /v_current_status IN \('delivered', 'cancelled'\)/i)
  assert.match(body, /UPDATE public\.orders AS orders[\s\S]*SET order_status = p_status/i)
})

test('status update relies on atomic notification trigger and exposes no service-role execution', () => {
  assert.ok(updateFunction)
  assert.match(migration, /trigger\/insert error propagates and rolls the update back/i)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_update_order_status\(uuid, text\) FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_update_order_status\(uuid, text\) TO authenticated/i)
  assert.doesNotMatch(updateFunction[1], /INSERT INTO public\.user_notifications/i)
  assert.match(migration, /service-role updates without auth\.uid\(\) remain unsupported/i)
})

test('only the authenticated RPC path can perform client order-status writes', () => {
  const preflight = migration.slice(0, migration.indexOf('$preflight$;'))
  assert.match(preflight, /has_column_privilege\('anon', 'public\.orders', 'order_status', 'UPDATE'\)/i)
  assert.match(preflight, /has_column_privilege\('authenticated', 'public\.orders', 'order_status', 'UPDATE'\)/i)
  assert.match(preflight, /Client roles must not update orders\.order_status directly/i)
  assert.match(migration, /CREATE FUNCTION public\.admin_update_order_status[\s\S]*SECURITY DEFINER/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_update_order_status\(uuid, text\) TO authenticated/i)
})

test('corrected RPC candidate is a replacement proposal with bound-independent trigger inspection', () => {
  assert.match(correctedCandidate, /PROPOSAL ONLY:[\s\S]*corrected replacement candidate[\s\S]*not an[\s\S]*additional migration/i)
  assert.match(correctedCandidate, /Do not apply this file if the original migration has[\s\S]*already been applied/i)
  const preflightEnd = correctedCandidate.indexOf('$preflight$;')
  assert.ok(preflightEnd > 0)
  const preflight = correctedCandidate.slice(0, preflightEnd)
  assert.match(preflight, /triggers\.tgrelid = 'public\.orders'::regclass/i)
  assert.match(preflight, /triggers\.tgenabled IN \('O', 'A'\)/i)
  assert.match(preflight, /v_trigger_type <> 17/i)
  assert.match(preflight, /OR cardinality\(v_trigger_columns\) <> 1/i)
  assert.match(preflight, /OR array_position\(v_trigger_columns, v_order_status_attnum\) IS NULL/i)
  assert.match(preflight, /pg_catalog\.pg_get_triggerdef\(triggers\.oid\)/i)
  assert.doesNotMatch(preflight, /pg_catalog\.pg_get_expr\s*\(/i)
  assert.match(preflight, /regexp_replace\(lower\(coalesce\(v_trigger_definition, ''\)\), '\[\[:space:\]\(\)\]', '', 'g'\)/i)
  assert.match(
    preflight,
    /coalesce\(substring\([\s\S]*FROM 'when\(\.\*\)executefunction'[\s\S]*\), ''\) <> 'old\.order_statusisdistinctfromnew\.order_statusandold\.buyer_idisnotnullandnotnew\.buyer_idisdistinctfromold\.buyer_id'/i,
  )
  assert.doesNotMatch(preflight, /tgattr::smallint\[\]\s+IS DISTINCT FROM\s+ARRAY/i)
  assert.doesNotMatch(preflight, /v_trigger_columns IS DISTINCT FROM ARRAY\[v_order_status_attnum\]/i)
})

test('corrected RPC candidate preserves authorization, locking, recipient, and terminal contracts', () => {
  const candidateFunction = correctedCandidate.match(
    /CREATE FUNCTION public\.admin_update_order_status\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$;/i,
  )
  assert.ok(candidateFunction, 'Expected admin status RPC in corrected replacement candidate')
  const body = candidateFunction[1]
  assert.match(body, /auth\.uid\(\)\s+IS NULL/i)
  assert.match(body, /FROM public\.admin_users[\s\S]*WHERE admins\.user_id = auth\.uid\(\)/i)
  assert.match(body, /FROM public\.orders AS orders[\s\S]*FOR UPDATE/i)
  assert.match(body, /SELECT orders\.buyer_id, orders\.order_status/i)
  assert.match(body, /v_current_status = p_status[\s\S]*changed := false[\s\S]*RETURN NEXT/i)
  assert.match(body, /v_current_status IN \('delivered', 'cancelled'\)/i)
  assert.doesNotMatch(body, /p_buyer_id|p_recipient_id|INSERT INTO public\.user_notifications/i)
  assert.match(correctedCandidate, /REVOKE ALL ON FUNCTION public\.admin_update_order_status\(uuid, text\) FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(correctedCandidate, /GRANT EXECUTE ON FUNCTION public\.admin_update_order_status\(uuid, text\) TO authenticated/i)
})

test('forward transition migration replaces only the validator with the agreed policy', () => {
  assert.match(transitionMigration, /CREATE OR REPLACE FUNCTION public\.validate_order_status_transition\(\)/i)
  assert.match(transitionMigration, /RETURNS trigger[\s\S]*LANGUAGE plpgsql[\s\S]*SECURITY INVOKER[\s\S]*SET search_path TO 'public', 'pg_temp'/i)
  const validator = transitionMigration.match(
    /CREATE OR REPLACE FUNCTION public\.validate_order_status_transition\(\)[\s\S]*?AS \$function\$([\s\S]*?)\$function\$;/i,
  )
  assert.ok(validator, 'Expected replacement validator body')
  const body = validator[1]
  for (const status of ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled']) {
    assert.match(body, new RegExp(`'${status}'`))
  }
  assert.match(body, /NEW\.order_status IS NOT DISTINCT FROM OLD\.order_status[\s\S]*RETURN NEW/i)
  assert.match(body, /OLD\.order_status IN \('delivered', 'cancelled'\)[\s\S]*terminal order status cannot be changed/i)
  assert.match(body, /NEW\.order_status = 'confirmed' AND NEW\.confirmed_at IS NULL[\s\S]*NEW\.confirmed_at := now\(\)/i)
  assert.match(body, /NEW\.order_status = 'cancelled' AND NEW\.cancelled_at IS NULL[\s\S]*NEW\.cancelled_at := now\(\)/i)
  assert.doesNotMatch(transitionMigration, /DROP TRIGGER|ALTER TABLE public\.orders|orders_prevent_snapshot_changes|orders_set_updated_at/i)
})

test('forward migration validates trigger columns without array-bound equality', () => {
  assert.match(transitionMigration, /cardinality\(triggers\.tgattr::smallint\[\]\)\s*=\s*1/i)
  assert.match(transitionMigration, /array_position\(triggers\.tgattr::smallint\[\], v_status_attnum\) IS NOT NULL/i)
  assert.doesNotMatch(transitionMigration, /tgattr::smallint\[\]\s+IS DISTINCT FROM\s+ARRAY/i)
  assert.match(transitionMigration, /orders_notify_buyer_on_status_change/i)
  assert.match(transitionMigration, /validate_order_status_transition\(\)/i)
  assert.match(transitionMigration, /Do not[\s\S]*service_role updates without auth\.uid\(\)/i)
})
