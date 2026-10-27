import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = await readFile(
  new URL('../supabase/migrations/20261025154400_persistent_notifications.sql', import.meta.url),
  'utf8',
)

const functionBody = (name) => {
  const match = migration.match(new RegExp(
    `CREATE FUNCTION public\\.${name}\\([\\s\\S]*?AS \\$function\\$([\\s\\S]*?)\\$function\\$;`,
    'i',
  ))
  assert.ok(match, `Expected function ${name} to exist`)
  return match[1]
}

test('notification migration preflights required columns and UUID admin membership before object creation', () => {
  const preflightEnd = migration.indexOf('$preflight$;')
  const tableCreation = migration.indexOf('CREATE TABLE public.user_notifications')
  assert.ok(preflightEnd > 0 && tableCreation > preflightEnd)
  assert.match(migration.slice(0, preflightEnd), /'admin_users', 'user_id', 'uuid'/i)
  assert.match(migration.slice(0, preflightEnd), /information_schema\.columns[\s\S]*udt_name = v_column\.udt_name/i)
  assert.match(migration.slice(0, preflightEnd), /v_migration_role_bypasses_rls/i)
  assert.match(migration.slice(0, preflightEnd), /v_admin_users_owner <>[\s\S]*v_admin_users_force_rls/i)
  assert.match(migration, /Deployment ordering:[\s\S]*authoritative history[\s\S]*do not replay/i)
  assert.match(migration, /Membership is tested with EXISTS[\s\S]*does not depend on[\s\S]*user_id being unique/i)
  assert.doesNotMatch(migration.slice(0, preflightEnd), /UNIQUE\s*\(\s*user_id\s*\)/i)
})

test('notification inserts require an authenticated admin and derive recipients from source rows', () => {
  for (const functionName of [
    'record_order_status_notification',
    'record_product_request_notification',
  ]) {
    const body = functionBody(functionName)
    assert.match(body, /auth\.uid\(\)\s+IS NULL/i)
    assert.match(body, /FROM public\.admin_users/i)
    assert.match(body, /WHERE admins\.user_id = auth\.uid\(\)/i)
    assert.match(body, /OLD\.buyer_id/i)
    assert.match(body, /NEW\.buyer_id IS DISTINCT FROM OLD\.buyer_id/i)
  }

  assert.match(migration, /OLD\.order_status IS DISTINCT FROM NEW\.order_status/i)
  assert.match(migration, /OLD\.status IS DISTINCT FROM NEW\.status[\s\S]*OLD\.buyer_message IS DISTINCT FROM NEW\.buyer_message/i)
  assert.match(functionBody('record_product_request_notification'), /NEW\.buyer_message IS DISTINCT FROM OLD\.buyer_message/i)
  assert.doesNotMatch(functionBody('record_product_request_notification'), /admin_note/i)
})

test('buyer notification reads and read-state mutations are restricted to auth.uid()', () => {
  assert.match(migration, /CREATE POLICY user_notifications_read_own[\s\S]*USING \(recipient_id = \(SELECT auth\.uid\(\)\)\)/i)
  assert.match(migration, /REVOKE ALL ON TABLE public\.user_notifications FROM PUBLIC, anon, authenticated, service_role/i)

  for (const functionName of [
    'list_my_notifications',
    'get_my_unread_notification_count',
    'mark_notification_read',
    'mark_all_notifications_read',
  ]) {
    const body = functionBody(functionName)
    assert.match(body, /auth\.uid\(\)/i)
    assert.match(body, /Authentication is required/i)
  }

  assert.match(functionBody('list_my_notifications'), /notifications\.recipient_id = v_recipient_id/i)
  assert.match(functionBody('get_my_unread_notification_count'), /notifications\.recipient_id = v_recipient_id/i)
  assert.match(functionBody('mark_notification_read'), /notifications\.recipient_id = v_recipient_id/i)
  assert.match(functionBody('mark_all_notifications_read'), /notifications\.recipient_id = v_recipient_id/i)
})

test('SECURITY DEFINER functions have fixed search paths and explicit execution grants', () => {
  const definerFunctions = migration.match(/CREATE FUNCTION public\.[\s\S]*?SECURITY DEFINER[\s\S]*?AS \$function\$[\s\S]*?\$function\$;/gi) || []
  assert.equal(definerFunctions.length, 6)
  for (const definition of definerFunctions) {
    assert.match(definition, /SET search_path TO 'public', 'pg_temp'/i)
  }

  assert.equal((migration.match(/REVOKE ALL ON FUNCTION public\./gi) || []).length, 6)
  assert.equal((migration.match(/GRANT EXECUTE ON FUNCTION public\./gi) || []).length, 4)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.list_my_notifications\(integer, integer\) TO authenticated/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_my_unread_notification_count\(\) TO authenticated/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.mark_notification_read\(uuid\) TO authenticated/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.mark_all_notifications_read\(\) TO authenticated/i)
})

test('order notification limitation does not bypass admin checks for backend writes', () => {
  assert.match(migration, /Service-role\/backend[\s\S]*without auth\.uid\(\) intentionally produce no notification/i)
  assert.match(migration, /Do not[\s\S]*weaken that membership check or accept a caller-supplied recipient/i)
  assert.match(functionBody('record_order_status_notification'), /IF auth\.uid\(\) IS NULL OR NOT EXISTS/i)
})

test('rollback documentation warns that dropping the table permanently deletes notification state', () => {
  assert.match(migration, /Rollback guidance[\s\S]*Dropping that table[\s\S]*permanently deletes notification history and read states/i)
  assert.match(migration, /ON DELETE[\s\S]*CASCADE[\s\S]*remove related notifications/i)
})
