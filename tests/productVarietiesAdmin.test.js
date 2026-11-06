import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { saveAdminProductVariant, validateProductVariantDrafts } from '../src/services/productVarieties.js'

const service = (await readFile(new URL('../src/services/products.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const app = (await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const varietiesMigration = (await readFile(
  new URL('../supabase/migrations/20261102000000_product_varieties.sql', import.meta.url),
  'utf8',
)).replace(/\r\n/g, '\n')
const workflowMigration = (await readFile(
  new URL('../supabase/migrations/20261103000000_admin_product_variety_workflows.sql', import.meta.url),
  'utf8',
)).replace(/\r\n/g, '\n')
const varietyPermissionsMigration = (await readFile(
  new URL('../supabase/migrations/20261107000000_fix_product_variety_read_permissions.sql', import.meta.url),
  'utf8',
)).replace(/\r\n/g, '\n')
const conversionMigration = (await readFile(
  new URL('../supabase/migrations/20261109000000_admin_convert_simple_product_to_first_variant.sql', import.meta.url),
  'utf8',
)).replace(/\r\n/g, '\n')

function migrationFunction(source, name) {
  const start = source.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`)
  const end = source.indexOf('$function$;', start)
  assert.ok(start >= 0 && end > start, `Missing database function ${name}`)
  return source.slice(start, end)
}

function serviceFunction(name) {
  const start = service.indexOf(`export async function ${name}(`)
  const next = service.indexOf('\nexport async function ', start + 1)
  assert.ok(start >= 0, `Missing service function ${name}`)
  return service.slice(start, next < 0 ? service.length : next)
}

test('variety creation and updates send complete RPC contracts with distinct new and existing unit IDs', () => {
  const create = serviceFunction('createAdminProductVariant')
  const update = serviceFunction('updateAdminProductVariant')

  assert.match(create, /validateProductVariantList\(\[variant\], false\)/)
  assert.match(create, /admin_create_product_variant/)
  for (const parameter of ['p_product_id', 'p_name_en', 'p_name_hi', 'p_is_available', 'p_sort_order', 'p_units']) {
    assert.match(create, new RegExp(`${parameter}:`))
  }
  assert.match(update, /validateProductVariantList\(\[variant\], true\)/)
  assert.match(update, /admin_update_product_variant/)
  for (const parameter of ['p_variant_id', 'p_name_en', 'p_name_hi', 'p_is_available', 'p_is_archived', 'p_sort_order', 'p_units']) {
    assert.match(update, new RegExp(`${parameter}:`))
  }
  assert.match(service, /includeOptionIds \? \{ \.\.\.unit, option_id \} : unit/)
  assert.match(service, /if \(!isUuid\(variant\?\.id\)\)/)
  assert.match(create, /getProductVariants\(savedProduct\)\.find\(\(variant\) => variant\.id === createdVariant\.id\)/)
  assert.match(update, /getProductVariants\(savedProduct\)\.find\(\(variant\) => variant\.id === updatedVariant\.id\)/)
})

test('admin variety save routing uses conversion only for a simple product with parent units', async () => {
  const calls = []
  const callbacks = {
    update: async () => { calls.push('update'); return { id: 'updated' } },
    convert: async () => { calls.push('convert'); return { id: 'converted', purchase_units: [{ id: 'parent-unit', variant_id: 'converted' }] } },
    create: async () => { calls.push('create'); return { id: 'created' } },
  }

  await saveAdminProductVariant({ id: 'product-1', variants: [], purchase_units: [{ id: 'parent-unit', variant_id: null }] }, { id: null }, callbacks)
  await saveAdminProductVariant({ id: 'product-1', variants: [{ id: 'archived', is_archived: true }], purchase_units: [{ id: 'parent-unit', variant_id: null }] }, { id: null }, callbacks)
  await saveAdminProductVariant({ id: 'product-1', variants: [] }, { id: 'existing' }, callbacks)

  assert.deepEqual(calls, ['convert', 'create', 'update'])
})

test('saveSingleVariant removes parent units only for conversion and keeps returned unit IDs', () => {
  const saveVariant = app.slice(app.indexOf('const saveSingleVariant'), app.indexOf('const setProductArchived'))

  assert.match(saveVariant, /unit\.variant_id == null/)
  assert.match(saveVariant, /savedVariant\.purchase_units/)
  assert.match(saveVariant, /unit\.variant_id !== savedVariant\.id/)
  assert.match(saveVariant, /setProducts\(\(current\) => current\.map\(\(item\) => item\.id === product\.id \? updatedProduct : item\)\)/)
  assert.match(saveVariant, /catch \(error\) \{[\s\S]*?setFeedback\(\(current\) => \(\{ \.\.\.current, \[product\.id\]: \{ type: 'error'/)
})

test('first-variety conversion preserves existing unit IDs and uses the dedicated RPC', () => {
  const conversion = migrationFunction(conversionMigration, 'admin_convert_simple_product_to_first_variant')
  const conversionService = serviceFunction('convertAdminSimpleProductToFirstVariant')

  assert.match(conversionService, /admin_convert_simple_product_to_first_variant/)
  assert.match(app, /parentUnits\.length > 0[\s\S]*?convertAdminSimpleProductToFirstVariant/)
  assert.match(app, /parentUnits\.length > 0[\s\S]*?: await createAdminProductVariant/)
  const firstVarietyBranch = app.slice(
    app.indexOf('if (isFirstVarietySave)'),
    app.indexOf('} else if (hasPersistedVariants)', app.indexOf('if (isFirstVarietySave)')),
  )
  assert.match(firstVarietyBranch, /parentUnits\.length > 0[\s\S]*?convertAdminSimpleProductToFirstVariant/)
  assert.match(firstVarietyBranch, /parentUnits\.length > 0\s*\?[\s\S]*?convertAdminSimpleProductToFirstVariant\([\s\S]*?: await createAdminProductVariant\(/)
  assert.match(app, /} else if \(hasPersistedVariants\)[\s\S]*?createAdminProductVariant/)
  for (const parameter of ['p_product_id', 'p_name_en', 'p_name_hi', 'p_is_available', 'p_sort_order', 'p_units']) {
    assert.match(conversionService, new RegExp(`${parameter}:`))
  }
  assert.match(conversion, /RETURNS public\.product_variants/)
  assert.match(conversion, /auth\.uid\(\) IS NULL/)
  assert.match(conversion, /FROM public\.admin_users/)
  assert.match(conversion, /v_product\.is_archived/)
  assert.match(conversion, /FOR UPDATE/)
  assert.match(conversion, /ORDER BY units\.id/)
  assert.match(conversion, /jsonb_typeof\(elements\.value->'option_id'\)/)
  assert.match(conversion, /GROUP BY lower\(btrim\(options\.unit_name\)\)\s+HAVING count\(\*\) > 1/)
  assert.match(conversion, /Purchase unit does not belong to this product as a parent-level unit/)
  assert.match(conversion, /variant_id = v_variant\.id/)
  assert.match(conversion, /SET is_active = false,[\s\S]*?variant_id = v_variant\.id/)
  assert.match(conversion, /INSERT INTO public\.product_purchase_units/)
  assert.doesNotMatch(conversion, /v_default_unit/)
  assert.match(conversion, /SET price = v_default_price,[\s\S]*?updated_at = now\(\)/)
  assert.doesNotMatch(conversion, /SET unit\s*=/)
  assert.doesNotMatch(conversion, /DELETE FROM public\.product_purchase_units/i)
  assert.match(conversionMigration, /REVOKE ALL ON FUNCTION public\.admin_convert_simple_product_to_first_variant/)
  assert.match(conversionMigration, /GRANT EXECUTE ON FUNCTION public\.admin_convert_simple_product_to_first_variant[\s\S]*?TO authenticated/)
  assert.match(conversionMigration, /NOTIFY pgrst, 'reload schema'/)
})

test('the update RPC preserves existing unit rows, inserts new units, and deactivates omitted units', () => {
  const update = migrationFunction(workflowMigration, 'admin_update_product_variant')
  const productLock = update.indexOf('FOR UPDATE')
  const varietyLock = update.indexOf('FOR UPDATE', productLock + 1)
  const unitLock = update.indexOf('FOR UPDATE', varietyLock + 1)

  assert.ok(productLock >= 0)
  assert.ok(varietyLock > productLock)
  assert.ok(unitLock > varietyLock)
  assert.match(update, /options\(option_id uuid, unit_name text, price numeric, is_active boolean, sort_order integer\)/)
  assert.match(update, /WHERE id = v_option\.option_id\s+AND product_id = v_product_id\s+AND variant_id = p_variant_id/)
  assert.match(update, /IF v_option\.option_id IS NULL THEN\s+INSERT INTO public\.product_purchase_units/)
  assert.match(update, /SET is_active = false,[\s\S]*?NOT EXISTS \([\s\S]*?options\.option_id = units\.id/)
  assert.match(update, /Purchase unit does not belong to this product and variety/)
  assert.doesNotMatch(update, /DELETE FROM public\.product_purchase_units/i)
  assert.match(update, /GROUP BY options\.option_id\s+HAVING count\(\*\) > 1/)
})

test('database and client validations reject duplicate variety/unit names and require an active unit', () => {
  assert.match(varietiesMigration, /product_variants_product_name_en_unique[\s\S]*?lower\(btrim\(name_en\)\)/)
  assert.match(varietiesMigration, /product_variants_product_name_hi_unique[\s\S]*?lower\(btrim\(name_hi\)\)/)
  assert.match(varietiesMigration, /GROUP BY lower\(btrim\(options\.unit_name\)\)\s+HAVING count\(\*\) > 1/)
  assert.match(varietiesMigration, /options\.is_active = true/)
  assert.match(workflowMigration, /GROUP BY lower\(btrim\(options\.unit_name\)\)\s+HAVING count\(\*\) > 1/)

  const valid = {
    name_en: 'Hybrid',
    name_hi: 'हाइब्रिड',
    is_available: true,
    purchase_units: [{ unit_name: 'kg', price: '30', is_active: true }],
  }
  assert.equal(validateProductVariantDrafts([valid, { ...valid, name_en: ' hybrid ' }]).error, 'duplicateVarieties')
  assert.equal(validateProductVariantDrafts([{
    ...valid,
    purchase_units: [
      { unit_name: 'kg', price: '30', is_active: true },
      { unit_name: ' KG ', price: '31', is_active: false },
    ],
  }]).error, 'duplicateUnits')
  assert.equal(validateProductVariantDrafts([{
    ...valid,
    purchase_units: [{ unit_name: 'kg', price: '30', is_active: false }],
  }]).error, 'noActiveUnit')
})

test('variety archive and restore preserve rows and are wired into the admin save flow', () => {
  const archive = migrationFunction(varietiesMigration, 'admin_archive_product_variant')
  const restore = migrationFunction(varietiesMigration, 'admin_restore_product_variant')

  assert.match(archive, /SET is_archived = true/)
  assert.match(restore, /Variant must have an active valid purchase unit/)
  assert.match(restore, /SET is_archived = false/)
  assert.doesNotMatch(archive, /DELETE FROM public\.product_variants/i)
  assert.match(service, /admin_archive_product_variant/)
  assert.match(service, /admin_restore_product_variant/)
  assert.match(app, /if \(!draftVariantIds\.has\(persistedVariant\.id\)\)[\s\S]*?archiveAdminProductVariant/)
  assert.match(app, /await restoreAdminProductVariant\(variant\.id\)/)
  assert.match(app, /savedById\.set\(savedVariant\.id, savedVariant\)/)
})

test('simple product saving remains on its unit RPC and variety saves include parent availability', () => {
  assert.match(serviceFunction('createAdminProduct'), /admin_create_product_with_units/)
  assert.match(serviceFunction('saveAdminProductUnits'), /admin_save_product_purchase_units/)
  assert.match(app, /await saveAdminProductUnits\(product\.id, draft\.units\)/)
  assert.match(app, /await updateAdminProductAvailability\(product\.id, draft\.isAvailable\)/)
  assert.match(app, /message: t\.adminSaved/)
})

test('variety product creation is atomic, retry-safe, and reports failures without partial success feedback', () => {
  const create = migrationFunction(workflowMigration, 'admin_create_product_with_variants')
  const createService = serviceFunction('createAdminProductWithVariants')
  const formStart = app.indexOf('function AdminCreateProductForm')
  const formEnd = app.indexOf('\nfunction PricingView', formStart)
  const form = app.slice(formStart, formEnd)

  assert.match(workflowMigration, /^BEGIN;/)
  assert.match(workflowMigration, /COMMIT;\s*$/)
  assert.match(create, /PRIMARY KEY|admin_product_creation_requests/)
  assert.match(create, /ON CONFLICT \(user_id, request_id\) DO NOTHING/)
  assert.match(create, /request_payload IS DISTINCT FROM/)
  assert.match(create, /IF v_request\.product_id IS NOT NULL THEN[\s\S]*?RETURN v_product/)
  assert.match(create, /public\.admin_create_product_variant\(/)
  assert.match(create, /public\.admin_archive_product_variant\(/)
  assert.match(create, /UPDATE public\.admin_product_creation_requests[\s\S]*?product_id = v_product\.id/)
  assert.match(createService, /admin_create_product_with_variants/)
  assert.match(createService, /if \(error\) throw error/)
  assert.match(form, /createAdminProductWithVariants\(/)
  assert.match(form, /requestId: creationRequestId/)
  assert.match(form, /catch \(error\)[\s\S]*?setFeedback\(\{ type: 'error'/)
  assert.ok(form.indexOf("if (!product?.id)") < form.indexOf("setFeedback({ type: 'success'"))
  assert.match(form, /if \(committedProduct\)[\s\S]*?setFeedback\(\{ type: 'success'/)
})

test('retrying a committed variety cannot create a duplicate and failed saves reload persisted IDs', () => {
  const create = migrationFunction(varietiesMigration, 'admin_create_product_variant')
  const save = app.slice(app.indexOf('const saveProduct = async'), app.indexOf('const setProductArchived = async'))

  assert.match(varietiesMigration, /CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_name_en_unique/)
  assert.match(varietiesMigration, /CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_name_hi_unique/)
  assert.match(create, /INSERT INTO public\.product_variants/)
  assert.match(save, /const refreshedProducts = await getAdminProducts\(\)/)
  assert.match(save, /const refreshedProduct = refreshedProducts\.find\(\(item\) => item\.id === product\.id\)/)
  assert.match(save, /makeAdminProductDraft\(refreshedProduct\)/)
})

test('deleting a product cascades only its idempotency record and leaves order history constraints unchanged', () => {
  assert.match(
    workflowMigration,
    /product_id uuid NULL REFERENCES public\.products\(id\) ON DELETE CASCADE/,
  )
  assert.match(
    workflowMigration,
    /ADD CONSTRAINT admin_product_creation_requests_product_id_fkey\s+FOREIGN KEY \(product_id\)\s+REFERENCES public\.products\(id\)\s+ON DELETE CASCADE/,
  )
  assert.match(workflowMigration, /DROP CONSTRAINT IF EXISTS admin_product_creation_requests_product_id_fkey/)
  assert.doesNotMatch(workflowMigration, /ALTER TABLE public\.order_items|DELETE FROM public\.order_items/i)
  assert.match(varietiesMigration, /FOREIGN KEY \(variant_id\)[\s\S]*?ON DELETE RESTRICT/)
  assert.match(varietiesMigration, /FOREIGN KEY \(purchase_unit_id\)[\s\S]*?ON DELETE RESTRICT/)
})

test('variety read grants preserve buyer RLS and restrict admin membership reads to authenticated self', () => {
  assert.match(varietyPermissionsMigration, /REVOKE ALL PRIVILEGES ON TABLE public\.admin_users FROM PUBLIC, anon, authenticated/)
  assert.match(varietyPermissionsMigration, /GRANT SELECT ON TABLE public\.admin_users TO authenticated/)
  assert.doesNotMatch(varietyPermissionsMigration, /GRANT .* ON TABLE public\.admin_users TO .*anon/i)
  assert.match(varietyPermissionsMigration, /CREATE POLICY admin_users_read_own_membership[\s\S]*?TO authenticated[\s\S]*?USING \(user_id = \(SELECT auth\.uid\(\)\)\)/)
  assert.match(varietyPermissionsMigration, /CREATE POLICY admin_users_authenticated_own_row_guard[\s\S]*?AS RESTRICTIVE[\s\S]*?TO authenticated[\s\S]*?USING \(user_id = \(SELECT auth\.uid\(\)\)\)/)
  assert.match(varietyPermissionsMigration, /CREATE POLICY admin_users_anon_no_access[\s\S]*?AS RESTRICTIVE[\s\S]*?TO anon[\s\S]*?USING \(false\)/)
  for (const table of ['product_variants', 'product_purchase_units']) {
    assert.match(varietyPermissionsMigration, new RegExp(`REVOKE ALL PRIVILEGES ON TABLE public\\.${table} FROM PUBLIC, anon, authenticated`))
    assert.match(varietyPermissionsMigration, new RegExp(`GRANT SELECT ON TABLE public\\.${table} TO anon, authenticated`))
  }
})

test('creation retries reuse the current request ID and the database rejects a changed payload', () => {
  const formStart = app.indexOf('function AdminCreateProductForm')
  const formEnd = app.indexOf('\nfunction PricingView', formStart)
  const form = app.slice(formStart, formEnd)
  const submitStart = form.indexOf('const submit = async')
  const submitEnd = form.indexOf('\n  return (', submitStart)
  const submit = form.slice(submitStart, submitEnd)
  const creationCallStart = submit.indexOf('const product = draft.hasVarieties')
  const creationCall = submit.slice(creationCallStart, submit.indexOf('if (!product?.id)', creationCallStart))

  assert.match(form, /useState\(\(\) => crypto\.randomUUID\(\)\)/)
  assert.match(form, /setCreationRequestId\(crypto\.randomUUID\(\)\)/)
  assert.match(submit, /requestId: creationRequestId/)
  assert.doesNotMatch(creationCall, /crypto\.randomUUID\(\)/)
  assert.match(form, /setCreationRequestId\(crypto\.randomUUID\(\)\)\s*\n\s*setDraft\(/)
  assert.match(migrationFunction(workflowMigration, 'admin_create_product_with_variants'), /request_payload IS DISTINCT FROM v_request_payload/)
})

test('image upload and failed product creation use guarded cleanup and surface cleanup failures', () => {
  const upload = serviceFunction('uploadProductImage')
  const remove = serviceFunction('removeUploadedProductImage')
  const formStart = app.indexOf('function AdminCreateProductForm')
  const formEnd = app.indexOf('\nfunction PricingView', formStart)
  const form = app.slice(formStart, formEnd)

  assert.match(upload, /if \(error\) \{[\s\S]*?await removeUploadedProductImage\(objectPath\)[\s\S]*?Image cleanup also failed/)
  assert.match(remove, /\.eq\('image_url', objectPath\)/)
  assert.match(remove, /if \(\(referencedProducts \|\| \[\]\)\.length > 0\)[\s\S]*?cannot be removed/)
  assert.ok(remove.indexOf('referenceError') < remove.indexOf("supabase.storage"))
  assert.match(form, /await findAdminProductByImagePath\(uploadedPath\)/)
  assert.match(form, /await removeUploadedProductImage\(uploadedPath\)/)
  assert.match(form, /setCreationRequestId\(crypto\.randomUUID\(\)\)/)
  assert.match(form, /adminImageCleanupError/)
  assert.match(form, /adminImagePreservedForReview/)
})

test('RPC JSON validation checks arrays, object fields, UUIDs, booleans, and bounded integer values before writes', () => {
  const update = migrationFunction(workflowMigration, 'admin_update_product_variant')
  const create = migrationFunction(workflowMigration, 'admin_create_product_with_variants')

  assert.match(update, /jsonb_typeof\(p_units\) IS DISTINCT FROM 'array'/)
  assert.match(update, /jsonb_typeof\(elements\.value\) IS DISTINCT FROM 'object'/)
  assert.match(update, /jsonb_typeof\(elements\.value->'option_id'\) NOT IN \('null', 'string'\)/)
  assert.match(update, /option_id'\) = 'string'[\s\S]*?!~\* '\^\[0-9a-f\]/)
  assert.match(update, /jsonb_typeof\(elements\.value->'is_active'\) IS DISTINCT FROM 'boolean'/)
  assert.match(update, /jsonb_typeof\(elements\.value->'sort_order'\) IS DISTINCT FROM 'number'/)

  assert.match(create, /jsonb_typeof\(p_variants\) IS DISTINCT FROM 'array'/)
  assert.match(create, /jsonb_typeof\(elements\.value->'purchase_units'\) IS DISTINCT FROM 'array'/)
  assert.match(create, /jsonb_typeof\(elements\.value->'is_available'\) IS DISTINCT FROM 'boolean'/)
  assert.match(create, /jsonb_typeof\(elements\.value->'is_archived'\) IS DISTINCT FROM 'boolean'/)
  assert.match(create, /New product varieties cannot contain malformed or existing purchase-unit IDs/)
  assert.ok(create.indexOf('Each variety must have valid names') < create.indexOf('INSERT INTO public.products'))
})
