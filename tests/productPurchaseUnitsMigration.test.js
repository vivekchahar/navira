import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = await readFile(
  new URL('../supabase/migrations/20261029000100_product_purchase_units.sql', import.meta.url),
  'utf8',
)
const safeMigration = await readFile(
  new URL('../supabase/migrations/20261029010000_product_purchase_units_safe_deploy.sql', import.meta.url),
  'utf8',
)
const archiveMigration = await readFile(
  new URL('../supabase/migrations/20260623000100_product_archive_support.sql', import.meta.url),
  'utf8',
)
const duplicateArchiveMigration = await readFile(
  new URL('../supabase/migrations/20261022172248_add_product_archive_support.sql', import.meta.url),
  'utf8',
)
const restoreMigration = await readFile(
  new URL('../supabase/migrations/20261030100000_fix_product_restore_purchase_units.sql', import.meta.url),
  'utf8',
)
const migrationDirectory = new URL('../supabase/migrations/', import.meta.url)
const discoveredMigrationNames = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith('.sql'))
  .sort()
const normalizedSafeMigration = safeMigration.replace(/\r\n/g, '\n')
const productsService = await readFile(new URL('../src/services/products.js', import.meta.url), 'utf8')
const createOrder = migration.match(
  /CREATE OR REPLACE FUNCTION public\.create_order\([\s\S]*?\$function\$([\s\S]*?)\$function\$;/i,
)?.[1]

test('purchase units are backfilled from existing product prices without replacing legacy columns', () => {
  assert.match(migration, /CREATE TABLE public\.product_purchase_units/)
  assert.match(migration, /SELECT products\.id, btrim\(products\.unit\), products\.price, true, 0/)
  assert.match(migration, /NOT EXISTS \([\s\S]*existing\.product_id = products\.id/)
  assert.match(migration, /ADD COLUMN purchase_unit_id uuid NULL/)
})

test('duplicate archive migration validates the column and preserves earlier archive behavior', () => {
  assert.match(archiveMigration, /ADD COLUMN is_archived boolean NOT NULL DEFAULT false/)
  assert.match(archiveMigration, /CREATE POLICY "Admins can read all product listings"/)
  assert.match(archiveMigration, /CREATE OR REPLACE FUNCTION public\.admin_restore_product/)

  assert.match(duplicateArchiveMigration, /^BEGIN;/)
  assert.match(duplicateArchiveMigration, /IF NOT EXISTS \([\s\S]*attname = 'is_archived'/)
  assert.match(duplicateArchiveMigration, /ADD COLUMN is_archived boolean NOT NULL DEFAULT false/)
  assert.match(duplicateArchiveMigration, /a\.atttypid = 'boolean'::regtype/)
  assert.match(duplicateArchiveMigration, /a\.attnotnull/)
  assert.match(duplicateArchiveMigration, /a\.attgenerated = ''/)
  assert.match(duplicateArchiveMigration, /pg_get_expr\(d\.adbin, d\.adrelid\) = 'false'/)
  assert.match(duplicateArchiveMigration, /is_archived has an incompatible definition/)
  assert.match(duplicateArchiveMigration, /COMMIT;\s*$/)
})

test('purchase-unit migration sequence supports fresh replay and ends with guarded restore replacement', () => {
  const expectedOrder = [
    '20260623000100_product_archive_support.sql',
    '20261022172248_add_product_archive_support.sql',
    '20261029000100_product_purchase_units.sql',
    '20261029010000_product_purchase_units_safe_deploy.sql',
    '20261030100000_fix_product_restore_purchase_units.sql',
  ]
  const migrationIndices = expectedOrder.map((name) => discoveredMigrationNames.indexOf(name))
  assert.ok(migrationIndices.every((index) => index >= 0))
  assert.deepEqual(migrationIndices, [...migrationIndices].sort((left, right) => left - right))
  assert.match(migration, /CREATE TABLE public\.product_purchase_units/)
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_restore_product/)
  assert.match(safeMigration, /CREATE TABLE IF NOT EXISTS public\.product_purchase_units/)
  assert.match(safeMigration, /DROP POLICY IF EXISTS "Buyers can read active purchase units/)
  assert.match(safeMigration, /CREATE POLICY "Buyers can read active purchase units/)
  assert.match(restoreMigration, /^BEGIN;/)
  assert.match(restoreMigration, /to_regclass\('public\.products'\)/)
  assert.match(restoreMigration, /Expected public\.products table/)
  assert.match(restoreMigration, /attname = 'id'[\s\S]*atttypid = 'uuid'::regtype/)
  assert.match(restoreMigration, /attname = 'is_archived'[\s\S]*atttypid = 'boolean'::regtype/)
  assert.match(restoreMigration, /attname = 'updated_at'[\s\S]*timestamp with time zone'::regtype/)
  assert.match(restoreMigration, /to_regclass\('public\.admin_users'\)/)
  assert.match(restoreMigration, /Expected public\.admin_users table/)
  assert.match(restoreMigration, /attname = 'user_id'[\s\S]*atttypid = 'uuid'::regtype/)
  assert.match(restoreMigration, /to_regclass\('public\.product_purchase_units'\)/)
  for (const [column, type] of [['product_id', 'uuid'], ['is_active', 'boolean'], ['price', 'numeric']]) {
    assert.match(restoreMigration, new RegExp(`attname = '${column}'[\\s\\S]*atttypid = '${type}'::regtype`))
  }
  assert.match(restoreMigration, /to_regprocedure\('public\.admin_restore_product\(uuid\)'\) IS NULL/)
  assert.match(restoreMigration, /prorettype = 'public\.products'::regtype/)
  assert.match(restoreMigration, /to_regprocedure\('auth\.uid\(\)'\) IS NULL/)
  assert.match(restoreMigration, /CREATE OR REPLACE FUNCTION public\.admin_restore_product/)
  assert.match(restoreMigration, /FROM public\.product_purchase_units AS u/)
  assert.match(restoreMigration, /u\.is_active = true[\s\S]*u\.price > 0/)
  assert.match(restoreMigration, /SET search_path TO 'pg_catalog', 'pg_temp'/)
  assert.match(restoreMigration, /COMMIT;\s*$/)
  assert.doesNotMatch(restoreMigration, /^\s*(?:GRANT|REVOKE|ALTER FUNCTION)\b/im)
  assert.doesNotMatch(safeMigration, /CREATE OR REPLACE FUNCTION public\.admin_restore_product/)
  assert.equal((restoreMigration.match(/\bauth\.uid\(\)/g) || []).length, 4)
  assert.doesNotMatch(restoreMigration, /(?<!\.)\buid\(\)/)
  assert.equal((safeMigration.match(/\bauth\.uid\(\)/g) || []).length, 8)
  assert.doesNotMatch(safeMigration, /(?<!\.)\buid\(\)/)
})

test('migration directory has no core application schema baseline', async () => {
  assert.ok(discoveredMigrationNames.includes('20260623000100_product_archive_support.sql'))
  assert.ok(discoveredMigrationNames.includes('20261030100000_fix_product_restore_purchase_units.sql'))

  const migrationSql = await Promise.all(discoveredMigrationNames.map((name) => (
    readFile(new URL(name, migrationDirectory), 'utf8')
  )))
  for (const table of ['products', 'admin_users', 'orders', 'order_items']) {
    assert.equal(
      migrationSql.some((sql) => new RegExp(`CREATE\\s+TABLE(?:\\s+IF\\s+NOT\\s+EXISTS)?\\s+(?:public\\.)?${table}\\b`, 'i').test(sql)),
      false,
      `Unexpected core table baseline for ${table}`,
    )
  }
})

test('buyers receive read-only active units while admin mutations use authenticated RPCs', () => {
  assert.match(migration, /REVOKE ALL ON TABLE public\.product_purchase_units FROM PUBLIC, anon, authenticated/)
  assert.match(migration, /GRANT SELECT ON TABLE public\.product_purchase_units TO anon, authenticated/)
  assert.match(migration, /Admins can read all product purchase units/)
  for (const functionName of [
    'admin_create_product_with_units',
    'admin_save_product_purchase_units',
    'admin_update_product_availability',
  ]) {
    const body = migration.match(new RegExp(`FUNCTION public\\.${functionName}\\([\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$;`, 'i'))?.[1]
    assert.match(body || '', /FROM public\.admin_users/)
    assert.match(body || '', /Admin access required/)
  }
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_update_product_listing\(uuid, numeric, boolean\) FROM PUBLIC, anon, authenticated/)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.create_order\(jsonb, uuid, text, text, uuid\) TO authenticated/)
  assert.match(migration, /Legacy product creation supports kg only[\s\S]*admin_create_product_with_units/)
  assert.match(safeMigration, /CREATE TABLE IF NOT EXISTS public\.product_purchase_units/)
  assert.match(safeMigration, /ADD COLUMN IF NOT EXISTS purchase_unit_id uuid NULL/)
  assert.match(safeMigration, /CREATE INDEX IF NOT EXISTS product_purchase_units_product_order_idx/)
  assert.doesNotMatch(safeMigration, /admin_update_product_listing\(uuid, numeric, boolean\)/)
  assert.match(safeMigration, /Existing public\.product_purchase_units has an incompatible or incomplete schema/)
  assert.match(safeMigration, /Existing public\.order_items\.purchase_unit_id must be a nullable uuid/)
  assert.match(safeMigration, /Purchase-unit backfill stopped: %s legacy products/)
  assert.match(safeMigration, /First up to 50 product IDs and values/)
  assert.match(safeMigration, /products\.price::numeric <> round\(products\.price::numeric, 2\)/)
  assert.match(safeMigration, /more-than-two-decimal price/)
  assert.match(safeMigration, /Correct those existing product records under an approved data-change procedure/)
  assert.doesNotMatch(safeMigration, /p\.oid::text LIKE/)
  assert.doesNotMatch(safeMigration, /WHERE NULLIF\(btrim\(products\.unit\), ''\) IS NOT NULL[\s\S]*?AND products\.price > 0/)
  assert.match(safeMigration, /FOREIGN KEY \(purchase_unit_id\)[\s\S]*?ON DELETE SET NULL/)
  assert.match(safeMigration, /ADD COLUMN IF NOT EXISTS purchase_unit_id uuid NULL/)
  assert.doesNotMatch(safeMigration, /(?:DELETE|UPDATE)\s+(?:FROM\s+)?public\.order_items/i)

  for (const [signature, role] of [
    ['admin_create_product_with_units(text, text, text, jsonb, text, boolean)', 'authenticated'],
    ['admin_save_product_purchase_units(uuid, jsonb)', 'authenticated'],
    ['admin_update_product_availability(uuid, boolean)', 'authenticated'],
    ['create_order(jsonb, uuid, text, text, uuid)', 'authenticated'],
  ]) {
    assert.ok(normalizedSafeMigration.includes(`REVOKE ALL ON FUNCTION public.${signature}\n  FROM PUBLIC, anon, authenticated`))
    assert.ok(normalizedSafeMigration.includes(`GRANT EXECUTE ON FUNCTION public.${signature}\n  TO ${role}`))
  }

  const securityDefinerFunctions = safeMigration.match(/CREATE OR REPLACE FUNCTION public\.[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path TO 'pg_catalog', 'pg_temp'/g) ?? []
  assert.equal(securityDefinerFunctions.length, 4)
  for (const functionName of [
    'admin_create_product_with_units',
    'admin_save_product_purchase_units',
    'admin_update_product_availability',
  ]) {
    const body = safeMigration.match(new RegExp(`FUNCTION public\\.${functionName}\\([\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$;`, 'i'))?.[1]
    assert.match(body || '', /FROM public\.admin_users/)
    assert.match(body || '', /Admin access required/)
  }
  const safeCreateOrder = safeMigration.match(
    /FUNCTION public\.create_order\([\s\S]*?\$function\$([\s\S]*?)\$function\$;/i,
  )?.[1]
  assert.match(safeCreateOrder || '', /Authentication is required/)
  assert.match(safeCreateOrder || '', /Delivery address is not owned by the current buyer/)
  assert.match(safeMigration, /NOTIFY pgrst, 'reload schema';\s*COMMIT;/)
})

test('checkout validates selected active units and snapshots their independent prices and labels', () => {
  assert.ok(createOrder)
  assert.match(createOrder, /requested\.purchase_unit_id IS NULL/)
  assert.match(createOrder, /units\.id = requested\.purchase_unit_id AND units\.product_id = products\.id/)
  assert.match(createOrder, /units\.is_active = true/)
  assert.match(createOrder, /sum\(requested\.quantity \* units\.price\)/)
  assert.match(createOrder, /lower\(btrim\(units\.unit_name\)\) NOT IN \('kg', 'kilogram', 'kilograms'\)[\s\S]*requested\.quantity <> trunc\(requested\.quantity\)/)
  assert.match(createOrder, /purchase_unit_id, product_name, product_unit,[\s\S]*units\.unit_name,[\s\S]*units\.price/)
  assert.match(createOrder, /FOR UPDATE OF products, units/)
  assert.match(migration, /product_unit_id uuid NULL|ADD COLUMN purchase_unit_id uuid NULL/)
  assert.doesNotMatch(migration, /UPDATE public\.order_items/i)
})

test('admin save RPC signature matches the frontend named arguments', () => {
  assert.match(safeMigration, /FUNCTION public\.admin_save_product_purchase_units\(\s*p_product_id uuid,\s*p_units jsonb\s*\)/)
  assert.match(productsService, /rpc\('admin_save_product_purchase_units',\s*\{\s*p_product_id: productId,\s*p_units: validatedUnits,\s*\}\)/)
})