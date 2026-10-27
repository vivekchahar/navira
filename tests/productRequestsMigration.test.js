import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migrationUrl = new URL('../supabase/migrations/20261023020300_product_requests.sql', import.meta.url)
const migration = await readFile(migrationUrl, 'utf8')

test('migration rejects an over-precision numeric before insertion', () => {
  const validationPosition = migration.indexOf('p_quantity_kg <> trunc(p_quantity_kg, 3)')
  const insertPosition = migration.indexOf('INSERT INTO public.product_requests')
  assert.notEqual(validationPosition, -1)
  assert.ok(insertPosition > validationPosition)
})

test('submission retries are serialized by the unique key and reject payload mismatches', () => {
  assert.match(migration, /ON CONFLICT \(buyer_id, idempotency_key\) DO NOTHING/i)
  assert.match(migration, /v_request\.requirements IS DISTINCT FROM v_requirements/i)
  assert.match(migration, /v_request\.quantity_kg <> p_quantity_kg/i)
})

test('migration limits buyer reads and explicitly revokes internal-note access', () => {
  assert.match(migration, /REVOKE ALL ON TABLE public\.product_requests FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(migration, /REVOKE SELECT \(admin_note\) ON TABLE public\.product_requests FROM PUBLIC, anon, authenticated, service_role/i)
  const selectGrant = migration.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.product_requests TO authenticated/i)
  assert.ok(selectGrant)
  assert.doesNotMatch(selectGrant[1], /\badmin_note\b|\bbuyer_id\b/i)
  assert.equal((migration.match(/CREATE POLICY /gi) || []).length, 1)
  assert.match(migration, /USING \(buyer_id = \(SELECT auth\.uid\(\)\)\)/i)
})

test('privileged RPCs use fixed search paths and enforce the intended identity checks', () => {
  assert.equal((migration.match(/^\s*SECURITY DEFINER/gim) || []).length, 4)
  assert.equal((migration.match(/SET search_path TO 'public', 'pg_temp'/gi) || []).length, 5)
  assert.match(migration, /v_buyer_id uuid := auth\.uid\(\)/i)
  assert.match(migration, /WHERE requests\.buyer_id = v_buyer_id/i)
  assert.equal((migration.match(/WHERE admins\.user_id = auth\.uid\(\)/gi) || []).length, 2)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_update_product_request[\s\S]*FROM PUBLIC, anon, authenticated/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_update_product_request[\s\S]*TO authenticated/i)
})

test('migration guards pre-existing objects and avoids assuming a postgres owner change', () => {
  assert.match(migration, /current_user IN \('anon', 'authenticated', 'authenticator'\)/i)
  assert.match(migration, /has_table_privilege\(current_user, 'public\.admin_users', 'SELECT'\)/i)
  assert.match(migration, /to_regclass\('public\.product_requests'\) IS NOT NULL/i)
  assert.match(migration, /A product-request function already exists/i)
  assert.doesNotMatch(migration, /ALTER (?:TABLE|FUNCTION)[\s\S]*OWNER TO postgres/i)
})

test('admin updates preserve messages and notes omitted by the client', () => {
  assert.match(migration, /buyer_message = COALESCE\(v_buyer_message, requests\.buyer_message\)/i)
  assert.match(migration, /admin_note = COALESCE\(v_admin_note, requests\.admin_note\)/i)
  assert.match(migration, /status transition is not permitted/i)
})
