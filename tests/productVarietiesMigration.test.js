import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = (await readFile(
  new URL('../supabase/migrations/20261102000000_product_varieties.sql', import.meta.url),
  'utf8',
)).replace(/\r\n/g, '\n')

function functionBody(name) {
  const definition = migration.match(
    new RegExp(
      `CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$;`,
      'i',
    ),
  )
  assert.ok(definition, `Missing function definition: ${name}`)
  return definition[1]
}

test('checkout preserves simple-product handling and validates every requested line', () => {
  const body = functionBody('create_order')
  assert.match(body, /Authentication is required/)
  assert.match(body, /Delivery address is not owned by the current buyer/)
  assert.match(body, /idempotency_key/)
  assert.match(body, /v_settings\.delivery_charge/)
  assert.match(body, /v_settings\.handling_charge/)
  assert.match(body, /COALESCE\(products\.name_en, products\.name_hi\)/)
  assert.match(body, /requested\.quantity > 10000/)
  assert.match(body, /requested\.quantity <> round\(requested\.quantity, 3\)/)
  assert.match(body, /requested\.quantity = trunc\(requested\.quantity\)/)
  assert.match(body, /requested\.variant_id IS NULL[\s\S]*units\.variant_id IS NULL/)
  assert.match(body, /NOT EXISTS \([\s\S]*any_variants/)
  assert.match(body, /NOT EXISTS \([\s\S]*variant_units/)
  assert.match(body, /GET DIAGNOSTICS v_inserted_count = ROW_COUNT/)
  assert.match(body, /v_inserted_count <> v_requested_count/)
})

test('checkout locks IDs in product, variant, purchase-unit order', () => {
  const body = functionBody('create_order')
  const productLock = body.indexOf('FOR v_product_id IN')
  const variantLock = body.indexOf('FOR v_variant_id IN')
  const unitLock = body.indexOf('FOR v_purchase_unit_id IN')

  assert.ok(productLock >= 0 && productLock < variantLock)
  assert.ok(variantLock < unitLock)
  assert.match(body.slice(productLock, variantLock), /ORDER BY requested\.product_id/)
  assert.match(body.slice(variantLock, unitLock), /ORDER BY requested\.variant_id/)
  assert.match(body.slice(unitLock), /ORDER BY requested\.purchase_unit_id/)
  assert.doesNotMatch(body, /FOR UPDATE OF products,\s*variants,\s*units/i)
})

test('variant-name preflight matches production TEXT NOT NULL columns', () => {
  for (const column of ['name_en', 'name_hi']) {
    const columnCheck = migration.match(
      new RegExp(`column_name = '${column}'([\\s\\S]*?)\\) THEN`, 'i'),
    )?.[1] ?? ''
    assert.match(columnCheck, /is_nullable = 'NO'/)
    assert.match(columnCheck, /data_type = 'text'/)
    assert.doesNotMatch(columnCheck, /character varying|character_maximum_length/)
  }
})

test('buyer purchase-unit policy gates active simple and variant units on visibility', () => {
  const policy = migration.match(
    /CREATE POLICY "Buyers can read active purchase units for available products"[\s\S]*?;/i,
  )?.[0]
  assert.ok(policy, 'Missing buyer purchase-unit read policy')
  assert.match(policy, /product_purchase_units\.is_active = true/)
  assert.match(policy, /parent\.id = public\.product_purchase_units\.product_id/)
  assert.match(policy, /parent\.is_available = true/)
  assert.match(policy, /parent\.is_archived = false/)
  assert.match(policy, /product_purchase_units\.variant_id IS NULL/)
  assert.match(
    policy,
    /EXISTS\s*\(\s*SELECT 1\s+FROM public\.product_variants AS variants\s+WHERE variants\.id = public\.product_purchase_units\.variant_id\s+AND variants\.product_id = parent\.id\s+AND variants\.is_available = true\s+AND variants\.is_archived = false/s,
  )
  assert.match(
    migration,
    /DROP POLICY IF EXISTS "Buyers can read active purchase units for available products"\s+ON public\.product_purchase_units/i,
  )
  assert.doesNotMatch(
    migration,
    /DROP POLICY(?: IF EXISTS)? "Admins can read all product purchase units"/i,
  )
})

test('variant composite unique index uses the exact referenced column order', () => {
  assert.match(migration, /pg_get_indexdef\(indexes\.indexrelid\)\s*~\s*'\\\(id, product_id\\\)\$'/)
  assert.match(
    migration,
    /CREATE UNIQUE INDEX product_variants_id_product_id_idx\s+ON public\.product_variants \(id, product_id\)/,
  )
  assert.doesNotMatch(
    migration,
    /CREATE UNIQUE INDEX product_variants_product_id_id_idx\s+ON public\.product_variants \(product_id, id\)/,
  )
})

test('composite purchase-unit foreign key preserves cascade behavior and exact column mapping', () => {
  assert.match(
    migration,
    /FOREIGN KEY \(variant_id, product_id\)\s+REFERENCES public\.product_variants\(id, product_id\)\s+ON DELETE CASCADE\s+DEFERRABLE INITIALLY DEFERRED/,
  )
  assert.match(
    migration,
    /constraint_row\.conkey = ARRAY\[variant_column\.attnum, product_column\.attnum\]::smallint\[\][\s\S]*?constraint_row\.confkey = ARRAY\[referenced_id\.attnum, referenced_product_id\.attnum\]::smallint\[\][\s\S]*?constraint_row\.confdeltype = 'c'/,
  )
  assert.match(
    migration,
    /Existing product_purchase_units_variant_product_fkey must map \(variant_id, product_id\) to product_variants\(id, product_id\) with ON DELETE CASCADE/,
  )
})

test('checkout rejects duplicate line keys independent of quantity and inserts snapshots without line_total', () => {
  const body = functionBody('create_order')
  assert.match(body, /GROUP BY requested\.product_id, requested\.variant_id, requested\.purchase_unit_id\s+HAVING count\(\*\) > 1/)
  assert.doesNotMatch(
    body.match(/GROUP BY requested\.product_id, requested\.variant_id, requested\.purchase_unit_id[\s\S]*?HAVING count\(\*\) > 1/)?.[0] ?? '',
    /quantity/,
  )

  const insert = body.match(/INSERT INTO public\.order_items \(([\s\S]*?)\)\s*SELECT/i)?.[1]
  assert.ok(insert, 'Expected one complete order_items INSERT')
  assert.match(insert, /product_id/)
  assert.match(insert, /variant_id/)
  assert.match(insert, /purchase_unit_id/)
  assert.match(insert, /variant_name/)
  assert.doesNotMatch(insert, /line_total/)
})

test('all snapshot fields are immutable and existing historical references use RESTRICT', () => {
  const trigger = functionBody('prevent_order_item_snapshot_changes')
  for (const column of [
    'product_id',
    'variant_id',
    'variant_name',
    'purchase_unit_id',
    'product_name',
    'product_unit',
    'quantity',
    'unit_price',
  ]) {
    assert.match(trigger, new RegExp(`NEW\\.${column} IS DISTINCT FROM OLD\\.${column}`))
  }
  assert.match(trigger, /NEW\.order_id IS DISTINCT FROM OLD\.order_id/)
  assert.match(
    migration,
    /FOREIGN KEY \(variant_id, product_id\)[\s\S]*?ON DELETE CASCADE/,
  )
  assert.match(migration, /FOREIGN KEY \(variant_id\)[\s\S]*?ON DELETE RESTRICT/)
  assert.match(migration, /FOREIGN KEY \(purchase_unit_id\)[\s\S]*?ON DELETE RESTRICT/)
  assert.doesNotMatch(
    migration.match(/ADD CONSTRAINT order_items_variant_id_fkey[\s\S]*?;/)?.[0] ?? '',
    /ON DELETE CASCADE/,
  )
  assert.doesNotMatch(
    migration.match(/ADD CONSTRAINT order_items_purchase_unit_id_fkey[\s\S]*?;/)?.[0] ?? '',
    /ON DELETE CASCADE/,
  )
  assert.match(migration, /DROP TRIGGER IF EXISTS order_items_prevent_snapshot_changes/)
  assert.equal((migration.match(/CREATE TRIGGER order_items_prevent_snapshot_changes/g) ?? []).length, 1)
})

test('variant admin RPCs enforce admin checks and fixed security-definer search paths', () => {
  const functionNames = [
    'admin_create_product_variant',
    'admin_update_product_variant',
    'admin_archive_product_variant',
    'admin_restore_product_variant',
    'admin_restore_product',
    'admin_save_product_purchase_units',
    'create_order',
  ]

  for (const name of functionNames) {
    const body = functionBody(name)
    assert.match(body, /FROM public\.admin_users|Authentication is required/)
    const declaration = migration.match(
      new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$`, 'i'),
    )?.[0] ?? ''
    assert.match(declaration, /SECURITY DEFINER/)
    assert.match(declaration, /SET search_path TO pg_catalog, pg_temp/)
  }
})

test('parent-unit save rejects variant products and only changes parent-level units', () => {
  const body = functionBody('admin_save_product_purchase_units')
  assert.match(body, /Products with variants cannot use parent-level purchase units/)
  assert.match(body, /units\.variant_id IS NULL/)
  assert.match(body, /product_purchase_units\.variant_id IS NULL/)
  assert.match(body, /WHERE public\.product_purchase_units\.product_id = p_product_id\s+AND public\.product_purchase_units\.variant_id IS NULL/)
  assert.match(body, /Purchase unit does not belong to this product as a parent-level unit/)
})

test('restore validation separates simple and variant products and requires usable variant units', () => {
  const restoreProduct = functionBody('admin_restore_product')
  const restoreVariant = functionBody('admin_restore_product_variant')
  assert.match(restoreProduct, /IF NOT v_has_variants THEN/)
  assert.match(restoreProduct, /units\.variant_id IS NULL/)
  assert.match(restoreProduct, /variants\.is_available = true/)
  assert.match(restoreProduct, /variants\.is_archived = false/)
  assert.match(restoreProduct, /units\.is_active = true/)
  assert.match(restoreVariant, /Variant must have an active valid purchase unit/)
  assert.match(restoreVariant, /units\.variant_id = p_variant_id/)
})

test('variant archival is reversible without deleting historical rows', () => {
  const archive = functionBody('admin_archive_product_variant')
  const restore = functionBody('admin_restore_product_variant')
  assert.match(archive, /SET is_archived = true/)
  assert.match(restore, /SET is_archived = false/)
  assert.doesNotMatch(archive, /DELETE FROM public\.product_variants/i)
  assert.doesNotMatch(restore, /DELETE FROM public\.product_variants/i)
})

test('existing line indexes and service-role permissions are preserved', () => {
  assert.doesNotMatch(migration, /DROP\s+INDEX[^;]*order_items_simple_line_unique/i)
  assert.doesNotMatch(migration, /DROP\s+INDEX[^;]*order_items_variant_line_unique/i)
  assert.doesNotMatch(migration, /DROP\s+INDEX\s+(?:IF EXISTS\s+)?public\.order_items_(?:simple|variant)_line_unique/i)
  for (const name of ['admin_save_product_purchase_units', 'admin_restore_product', 'create_order']) {
    assert.match(
      migration,
      new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\([\\s\\S]*?TO authenticated, postgres, service_role`, 'i'),
    )
  }
})

test('admin variant mutations use the shared product-before-variant-before-unit sequence', () => {
  for (const name of [
    'admin_create_product_variant',
    'admin_update_product_variant',
    'admin_archive_product_variant',
    'admin_restore_product_variant',
  ]) {
    const body = functionBody(name)
    const productLock = body.indexOf('FOR UPDATE')
    const variantLock = body.indexOf('FOR UPDATE', productLock + 1)
    const unitLock = body.indexOf('FOR UPDATE', variantLock + 1)
    assert.ok(productLock >= 0, `${name}: product lock`)
    assert.ok(variantLock > productLock, `${name}: variant lock after product lock`)
    assert.ok(unitLock > variantLock, `${name}: unit lock after variant lock`)
  }
})
