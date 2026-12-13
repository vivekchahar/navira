import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validateCreatedOrderMatchesCheckout } from '../src/services/orderCreationValidation.js'
import {
  appendProductVariantDraft,
  attachPurchaseUnitsToVariants,
  createProductVariantDraft,
  demoVarietyProducts,
  getBuyerPurchaseUnits,
  getBuyerVisibleVariants,
  isBuyerProductVisible,
  makeCartLineKey,
  mergeUpdatedProductDetails,
  moveProductVariantDraft,
  parseCartLine,
  removeProductVariantDraft,
  updateProductVariantDraft,
  validateProductVariantDrafts,
} from '../src/services/productVarieties.js'
import { validatePurchaseUnitDrafts } from '../src/services/purchaseUnits.js'
import { translations as translationMap } from '../src/i18n/translations.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const productService = await readFile(new URL('../src/services/products.js', import.meta.url), 'utf8')
const translations = await readFile(new URL('../src/i18n/translations.js', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const modelTypes = await readFile(new URL('../src/types/productVarieties.d.ts', import.meta.url), 'utf8')
const orderService = await readFile(new URL('../src/services/orders.js', import.meta.url), 'utf8')
const purchaseUnitMigration = await readFile(new URL('../supabase/migrations/20261029000100_product_purchase_units.sql', import.meta.url), 'utf8')
const varietiesMigration = await readFile(new URL('../supabase/migrations/20261102000000_product_varieties.sql', import.meta.url), 'utf8')
const productDetailsMigration = await readFile(new URL('../supabase/migrations/20261108000000_admin_product_details_workflow.sql', import.meta.url), 'utf8')

const tomato = demoVarietyProducts.find((product) => product.id === 'demo-tomato')

test('simple products retain active unit choices and independent prices', () => {
  const potato = demoVarietyProducts.find((product) => product.id === 'demo-potato')
  assert.equal(isBuyerProductVisible(potato), true)
  assert.deepEqual(getBuyerPurchaseUnits(potato).map(({ unit_name, price }) => [unit_name, price]), [
    ['kg', 20],
    ['katta', 900],
  ])
})

test('variety products present available varieties in configured order with their own units and prices', () => {
  assert.deepEqual(getBuyerVisibleVariants(tomato).map((variant) => variant.name_en), ['Hybrid', 'Desi', 'Cherry'])
  assert.deepEqual(getBuyerPurchaseUnits(tomato, 'demo-tomato-hybrid').map(({ unit_name, price }) => [unit_name, price]), [
    ['kg', 30],
    ['crate', 600],
  ])
  assert.deepEqual(getBuyerPurchaseUnits(tomato, 'demo-tomato-desi').map(({ unit_name, price }) => [unit_name, price]), [
    ['kg', 25],
    ['crate', 500],
  ])
  assert.deepEqual(getBuyerPurchaseUnits(tomato, 'demo-tomato-cherry').map(({ unit_name, price }) => [unit_name, price]), [
    ['kg', 80],
    ['packet', 100],
  ])
  assert.ok(demoVarietyProducts.every((product) => product.is_demo === true))
})

test('variety selection resolves only that variety’s unit prices and never uses the parent default price', () => {
  const product = { ...tomato, price: 9999 }
  const selectedVariantId = 'demo-tomato-desi'
  const visibleVariantIds = getBuyerVisibleVariants(product).map((variant) => variant.id)
  const selectedUnits = getBuyerPurchaseUnits(product, selectedVariantId)

  assert.ok(visibleVariantIds.includes(selectedVariantId))
  assert.deepEqual(selectedUnits.map(({ unit_name, price }) => [unit_name, price]), [
    ['kg', 25],
    ['crate', 500],
  ])
  assert.ok(selectedUnits.every((unit) => unit.price !== product.price))
  assert.match(appSource, /onClick=\{\(\) => chooseVariant\(product, item\.id\)\}/)
  assert.match(appSource, /formatPrice\(unit\.price, language\)[\s\S]*getProductUnit\(unit\.unit_name, language, t\)/)
  assert.match(appSource, /getBuyerPurchaseUnits\(product, variantId\)/)
})

test('creating and editing a variety draft validates localized names, unique units, active flags, and prices', () => {
  const first = createProductVariantDraft(0)
  assert.equal(first.name_en, '')
  assert.equal(first.purchase_units[0].price, '')
  assert.deepEqual(validateProductVariantDrafts([]).value, [])
  assert.equal(validateProductVariantDrafts([first]).error, 'missingNames')

  const created = {
    ...first,
    name_en: 'Hybrid',
    name_hi: 'हाइब्रिड',
    purchase_units: [
      { ...first.purchase_units[0], unit_name: 'kg', price: '30.50', is_active: true },
      { id: null, unit_name: 'crate', price: '600', is_active: false },
    ],
  }
  const valid = validateProductVariantDrafts([created])
  assert.equal(valid.error, undefined)
  assert.deepEqual(valid.value[0].purchase_units.map(({ unit_name, price, is_active }) => [unit_name, price, is_active]), [
    ['kg', 30.5, true],
    ['crate', 600, false],
  ])
  assert.equal(validateProductVariantDrafts([
    created,
    { ...created, name_en: ' hybrid ', name_hi: 'दूसरी किस्म' },
  ]).error, 'duplicateVarieties')
  assert.equal(validateProductVariantDrafts([{
    ...created,
    purchase_units: [created.purchase_units[0], { ...created.purchase_units[0], id: null }],
  }]).error, 'duplicateUnits')
  assert.equal(validateProductVariantDrafts([{
    ...created,
    purchase_units: [{ ...created.purchase_units[0], price: '0' }],
  }]).error, 'invalidPrice')
  assert.equal(validateProductVariantDrafts([{
    ...created,
    purchase_units: [{ ...created.purchase_units[0], unit_name: '' }],
  }]).error, 'invalidUnitName')
  assert.equal(validateProductVariantDrafts([{
    ...created,
    purchase_units: created.purchase_units.map((unit) => ({ ...unit, is_active: false })),
  }]).error, 'noActiveUnit')
})

test('variety draft edits, archive toggles, reordering and removal update only the selected draft', () => {
  const first = { ...createProductVariantDraft(0), name_en: 'Hybrid', name_hi: 'हाइब्रिड' }
  const second = { ...createProductVariantDraft(1), name_en: 'Desi', name_hi: 'देसी' }
  const edited = updateProductVariantDraft([first, second], 0, {
    name_en: 'Cherry',
    is_available: false,
    is_archived: true,
    purchase_units: [{ id: null, unit_name: 'packet', price: '100', is_active: true }],
  })

  assert.equal(edited[0].name_en, 'Cherry')
  assert.equal(edited[0].is_available, false)
  assert.equal(edited[0].is_archived, true)
  assert.equal(edited[0].purchase_units[0].unit_name, 'packet')
  assert.equal(edited[1], second)

  const reordered = moveProductVariantDraft(edited, 1, -1)
  assert.deepEqual(reordered.map(({ name_en, sort_order }) => [name_en, sort_order]), [
    ['Desi', 0],
    ['Cherry', 1],
  ])
  const removed = removeProductVariantDraft(reordered, 0)
  assert.deepEqual(removed.map(({ name_en, sort_order }) => [name_en, sort_order]), [['Cherry', 0]])
  assert.equal(moveProductVariantDraft(removed, 0, 1), removed)
})

test('first variety inherits existing parent purchase units without losing IDs or prices', () => {
  const parentUnits = [
    { id: 'unit-1', unit_name: 'kg', price: 30, is_active: true, sort_order: 0 },
    { id: 'unit-2', unit_name: 'crate', price: 500, is_active: true, sort_order: 1 },
  ]

  const first = appendProductVariantDraft([], parentUnits)
  const second = appendProductVariantDraft(first, parentUnits)

  assert.deepEqual(first[0].purchase_units, [
    { id: 'unit-1', unit_name: 'kg', price: '30', is_active: true, sort_order: 0 },
    { id: 'unit-2', unit_name: 'crate', price: '500', is_active: true, sort_order: 1 },
  ])
  assert.deepEqual(second[1].purchase_units, [
    { id: null, unit_name: 'kg', price: '', is_active: true, sort_order: 0 },
  ])
})

test('variety create, edit, archive, reorder and removal controls are embedded in add/edit product forms', () => {
  assert.match(appSource, /function AdminProductVarietiesEditor/)
  assert.match(appSource, /<AdminProductVarietiesEditor/)
  assert.match(appSource, /<AdminCreateProductForm/)
  assert.match(appSource, /admin-variety-draft-list/)
  assert.match(appSource, /removeProductVariantDraft\(variants, index\)/)
  assert.match(appSource, /moveProductVariantDraft\(variants, index, direction\)/)
  assert.match(appSource, /updateProductVariantDraft\(variants, index, changes\)/)
  assert.match(appSource, /onClick=\{\(\) => updateVariant\(index, \{ is_archived: !variant\.is_archived \}\)\}/)
  assert.match(appSource, /onChange=\{\(units\) => updateVariantUnits\(index, units\)\}/)
  assert.doesNotMatch(appSource, /activeSection === 'varieties-demo'/)
})

test('redesigned admin workspace supports product selection, variety expansion, prices, edits, and archive filters', () => {
  assert.match(appSource, /function AdminProductsWorkspace/)
  assert.match(appSource, /setSelectedProductId\(product\.id\)/)
  assert.match(appSource, /aria-pressed=\{selected\}/)
  assert.match(appSource, /admin-products-filters/)
  assert.match(appSource, /product\.name_en \|\| ''\} \$\{product\.name_hi \|\| ''\}/)
  assert.match(appSource, /setExpandedVarietyKey\(expanded \? '' : variantKey\)/)
  assert.match(appSource, /aria-expanded=\{expanded\}/)
  assert.match(appSource, /formatPrice\(unit\.price, language\)/)
  assert.match(appSource, /setEditingVarietyKey\(editing \? '' : variantKey\)/)
  assert.match(appSource, /adminStatusArchived/)
  assert.match(appSource, /archiveOrRestoreVariety\(index, !variant\.is_archived\)/)
  assert.match(appSource, /removeProductVariantDraft\(variants, index\)/)
  assert.match(styles, /\.admin-products-workspace\s*\{[^}]*grid-template-columns/s)
  assert.match(styles, /@media \(max-width: 760px\)/)
  for (const locale of ['en', 'hi']) {
    for (const key of [
      'adminSearchProducts',
      'adminFilterCategory',
      'adminStatusFilter',
      'adminVarietyCount',
      'adminTabVarieties',
      'adminTabDetails',
      'adminTabImages',
      'adminPurchaseUnitColumn',
      'adminPriceColumn',
      'adminRemoveUnsavedVariety',
      'adminDetailsEditHint',
      'adminNoParentUnits',
      'adminAvailability',
      'adminReplaceImageHint',
      'adminProductDetailsSaved',
      'adminProductDetailsSaveError',
      'adminImageCleanupWarning',
      'adminManagePricesUnits',
      'adminCurrentPrice',
      'adminSavePrices',
      'adminPriceSaveSuccess',
      'adminPriceSaveError',
      'adminVarietySaved',
      'adminVarietySaveError',
    ]) {
      assert.ok(translationMap[locale][key], `${locale} translation missing ${key}`)
    }
  }
})

test('Add Variety is visible with zero saved varieties and opens a cancellable editable draft', () => {
  const workspace = appSource.slice(appSource.indexOf('function AdminProductsWorkspace'), appSource.indexOf('function AdminPurchaseUnitEditor'))
  const draft = appendProductVariantDraft([])

  assert.match(workspace, /<button className="primary-button" type="button" onClick=\{addVariety\}/)
  assert.doesNotMatch(workspace, /persistedVariants\.length > 0 && <button[^>]*adminAddVariety/)
  assert.match(workspace, /const addVariety = \(\) => \{[\s\S]*?appendProductVariantDraft\(\s*variants,\s*persistedVariants\.length === 0 \? parentUnits : \[\],\s*\)[\s\S]*?setExpandedVarietyKey\(newKey\)[\s\S]*?setEditingVarietyKey\(newKey\)/)
  assert.match(workspace, /adminCancelVariety/)
  assert.match(workspace, /const cancelVarietyDraft = \(index\) => \{[\s\S]*?removeProductVariantDraft\(variants, index\)[\s\S]*?hasVarieties: persistedVariants\.length > 0 \|\| nextVariants\.length > 0/)
  assert.match(workspace, /onClick=\{\(\) => void saveVariety\(index\)\}/)
  assert.match(workspace, /adminNameEnglish[\s\S]{0,150}adminNameHindi/)
  assert.match(workspace, /<AdminVariantPurchaseUnitEditor/)
  assert.deepEqual({
    id: draft[0].id,
    englishName: draft[0].name_en,
    hindiName: draft[0].name_hi,
    available: draft[0].is_available,
    unitName: draft[0].purchase_units[0].unit_name,
    unitPrice: draft[0].purchase_units[0].price,
  }, {
    id: null,
    englishName: '',
    hindiName: '',
    available: true,
    unitName: 'kg',
    unitPrice: '',
  })
  assert.match(workspace, /adminVarietyMetadataUnsupported/)
  assert.doesNotMatch(workspace, /adminVarietiesBlocked/)
  assert.match(workspace, /adminSaveVarietiesOneAtATime/)
})

test('variety persistence schema supports bilingual names and independent units but not grade, size, or origin', () => {
  const createRpcStart = varietiesMigration.indexOf('CREATE OR REPLACE FUNCTION public.admin_create_product_variant(')
  const createRpcEnd = varietiesMigration.indexOf('$function$;', createRpcStart)
  const createRpc = varietiesMigration.slice(createRpcStart, createRpcEnd)

  assert.match(createRpc, /p_name_en text,[\s\S]*p_name_hi text/)
  assert.match(createRpc, /product_id, name_en, name_hi, is_available, is_archived, sort_order/)
  assert.match(createRpc, /product_id, variant_id, unit_name, price, is_active, sort_order/)
  assert.doesNotMatch(createRpc, /\b(?:grade|size|origin)\b/i)
  assert.doesNotMatch(productService.match(/const productColumns = '([^']+)'/)?.[1] || '', /\b(?:grade|size|origin)\b/i)
})

test('Edit product opens a dedicated persisted editor while Details remains a read-only overview', () => {
  const workspace = appSource.slice(appSource.indexOf('function AdminProductsWorkspace'), appSource.indexOf('function AdminPurchaseUnitEditor'))
  const detailsStart = workspace.indexOf("{selectedTab === 'details'")
  const detailsEnd = workspace.indexOf("{selectedTab === 'images'", detailsStart)
  const detailsView = workspace.slice(detailsStart, detailsEnd)
  const editorStart = workspace.indexOf('role="dialog"')
  const editorEnd = workspace.indexOf('</form>', editorStart)
  const editor = workspace.slice(editorStart, editorEnd)
  const updateService = productService.slice(productService.indexOf('export async function updateAdminProductDetails('), productService.indexOf('\nexport async function saveAdminProductUnits', productService.indexOf('export async function updateAdminProductDetails(')))
  const updateRpc = productDetailsMigration.slice(
    productDetailsMigration.indexOf('CREATE OR REPLACE FUNCTION public.admin_update_product_details('),
    productDetailsMigration.indexOf('$function$;', productDetailsMigration.indexOf('CREATE OR REPLACE FUNCTION public.admin_update_product_details(')),
  )

  assert.match(workspace, /onClick=\{openProductEditor\}/)
  assert.match(workspace, /const openProductEditor = \(\) => \{[\s\S]*?setProductEditorOpen\(true\)/)
  assert.match(workspace, /onSubmit=\{submitProductEditor\}/)
  assert.match(editor, /adminNameEnglish/)
  assert.match(editor, /adminNameHindi/)
  assert.match(editor, /adminCategory/)
  assert.match(editor, /adminProductImage/)
  assert.match(editor, /adminAvailable/)
  assert.match(editor, /adminCancelVariety|t\.cancel/)
  assert.match(workspace, /saveProductDetails\(selectedProduct, productEditDraft\)/)
  assert.match(detailsView, /selectedProduct\.name_en/)
  assert.match(detailsView, /selectedProduct\.name_hi/)
  assert.match(detailsView, /selectedProduct\.category/)
  assert.match(detailsView, /selectedProduct\.is_available/)
  assert.match(detailsView, /<AdminManagePricesAndUnits/)
  assert.match(detailsView, /units=\{parentUnits\}/)
  assert.match(detailsView, /adminDetailsEditHint/)
  assert.doesNotMatch(detailsView, /<input|<select|<AdminPurchaseUnitEditor/)
  assert.match(updateService, /admin_update_product_details/)
  for (const parameter of ['p_product_id', 'p_name_en', 'p_name_hi', 'p_category', 'p_image_url', 'p_is_available']) {
    assert.match(updateService, new RegExp(`${parameter}:`))
  }
  assert.match(appSource, /mergeUpdatedProductDetails\(product, savedRow\)/)
  assert.match(appSource, /setProducts\(\(current\) => current\.map\(\(item\) => item\.id === product\.id \? updatedProduct : item\)\)/)
  assert.match(updateRpc, /SECURITY DEFINER/)
  assert.match(updateRpc, /SET search_path TO pg_catalog, pg_temp/)
  assert.match(updateRpc, /FROM public\.admin_users/)
  assert.match(updateRpc, /SET name_en = btrim\(p_name_en\),[\s\S]*image_url = p_image_url,[\s\S]*is_available = p_is_available,[\s\S]*updated_at = now\(\)/)
  assert.doesNotMatch(updateRpc, /purchase_units|product_variants|is_archived/)
  assert.match(updateService, /updatedProduct\.id !== productId/)
  assert.match(productDetailsMigration, /REVOKE ALL ON FUNCTION public\.admin_update_product_details[\s\S]*FROM PUBLIC, anon, authenticated/)
  assert.match(productDetailsMigration, /GRANT EXECUTE ON FUNCTION public\.admin_update_product_details[\s\S]*TO authenticated/)

  const existingUnit = { id: 'existing-unit', variant_id: null, unit_name: 'kg', price: 42, is_active: true }
  const existingVariantUnit = { id: 'variant-unit', variant_id: 'variety-1', unit_name: 'crate', price: 400, is_active: true }
  const existingVariant = { id: 'variety-1', name_en: 'Royal Gala', purchase_units: [existingVariantUnit] }
  const existingProduct = {
    id: 'product-1',
    purchase_units: [existingUnit, existingVariantUnit],
    variants: [existingVariant],
  }
  const mergedProduct = mergeUpdatedProductDetails(existingProduct, {
    id: 'product-1',
    name_en: 'Updated Apple',
    category: 'Fruits',
    image_url: 'products/new-image.png',
    is_available: false,
  })

  assert.equal(mergedProduct.id, existingProduct.id)
  assert.deepEqual(mergedProduct.purchase_units, existingProduct.purchase_units)
  assert.deepEqual(mergedProduct.variants, existingProduct.variants)
  assert.equal(mergedProduct.variants[0].purchase_units[0].id, existingVariantUnit.id)
})

test('simple product prices and units have an explicit editor and save through the parent-unit RPC', () => {
  const editor = appSource.slice(appSource.indexOf('function AdminManagePricesAndUnits'), appSource.indexOf('function AdminProductVarietiesEditor'))
  const details = appSource.slice(appSource.indexOf("{selectedTab === 'details'"), appSource.indexOf("{selectedTab === 'images'"))
  const parentSave = appSource.slice(appSource.indexOf('const saveParentPurchaseUnits'), appSource.indexOf('const saveSingleVariant'))

  assert.match(details, /<AdminManagePricesAndUnits/)
  assert.match(details, /onSave=\{saveParentUnits\}/)
  assert.match(editor, /adminCurrentPrice/)
  assert.match(editor, /type="number" min="0\.01"[^>]*step="0\.01"/)
  assert.match(editor, /checked=\{Boolean\(unit\.is_active\)\}/)
  assert.match(editor, /onClick=\{\(\) => void submit\(\)\}/)
  assert.match(editor, /await onSave\(unitDrafts\)/)
  assert.match(editor, /setUnitDrafts\(\(current\) => \[\.\.\.current,[\s\S]*?id: null/)
  assert.match(parentSave, /saveAdminProductUnits\(product\.id, units\)/)
  assert.match(parentSave, /variantUnits/)
  assert.match(productService, /admin_save_product_purchase_units/)
})

test('variety price editor saves only its selected variety and leaves sibling unit IDs untouched', () => {
  const workspace = appSource.slice(appSource.indexOf('function AdminProductsWorkspace'), appSource.indexOf('function AdminPurchaseUnitEditor'))
  const saveVariant = appSource.slice(appSource.indexOf('const saveSingleVariant'), appSource.indexOf('const setProductArchived'))
  const existingId = 'purchase-unit-existing'
  const unitDrafts = [
    { id: existingId, unit_name: 'kg', price: '120.25', is_active: true },
    { id: null, unit_name: 'crate', price: '1000', is_active: true },
  ]
  const valid = validatePurchaseUnitDrafts(unitDrafts)

  assert.match(workspace, /onSave=\{\(nextUnits\) => saveVariantUnits\(variant, nextUnits\)\}/)
  assert.match(workspace, /const saveVariantUnits = \(variant, units\) => saveSingleVariant\(selectedProduct, \{[\s\S]*?purchase_units: units/)
  assert.match(saveVariant, /saveAdminProductVariant\(product, variantDraft, \{/)
  assert.match(saveVariant, /update: updateAdminProductVariant/)
  assert.match(saveVariant, /convert: convertAdminSimpleProductToFirstVariant/)
  assert.match(saveVariant, /create: createAdminProductVariant/)
  assert.match(saveVariant, /filter\(\(unit\) => \(\s*unit\.variant_id !== savedVariant\.id/)
  assert.match(saveVariant, /existingDraft\.variants \|\| \[\]/)
  assert.match(saveVariant, /updatedVariants\[savedIndex\] = savedVariant/)
  assert.match(saveVariant, /updatedVariants\.push\(savedVariant\)/)
  assert.match(productService, /p_units: validatedVariant\.purchase_units/)
  assert.deepEqual(valid.value.map(({ option_id }) => option_id), [existingId, null])
})

test('price editor rejects missing, non-positive, and over-precision prices without saving', () => {
  const editor = appSource.slice(appSource.indexOf('function AdminManagePricesAndUnits'), appSource.indexOf('function AdminProductVarietiesEditor'))

  assert.match(editor, /validatePurchaseUnitDrafts\(unitDrafts\)/)
  assert.match(editor, /if \(validation\.error\)[\s\S]*?setFeedback\(\{ type: 'error'/)
  assert.match(editor, /adminInvalidVarietyPrice/)
  assert.match(editor, /adminPriceSaveError/)
  assert.match(validatePurchaseUnitDrafts([{ unit_name: 'kg', price: '', is_active: true }]).error, /price/i)
  assert.match(validatePurchaseUnitDrafts([{ unit_name: 'kg', price: '0', is_active: true }]).error, /price/i)
  assert.match(validatePurchaseUnitDrafts([{ unit_name: 'kg', price: '1.001', is_active: true }]).error, /two decimal/i)
})

test('simple-to-variety conversion uses the atomic RPC while new variety products use the existing workflow', () => {
  const createRpc = productService.match(/supabase\.rpc\('admin_create_product_with_units',[\s\S]{0,300}/)?.[0] || ''
  assert.match(createRpc, /p_units: validatedUnits/)
  assert.match(productService, /supabase\.rpc\('admin_create_product_with_variants'/)
  assert.match(productService, /supabase\.rpc\('admin_convert_simple_product_to_first_variant'/)
  assert.match(varietiesMigration, /Parent-level and variant-level purchase units cannot be mixed for the same product/)
  assert.match(appSource, /parentUnits\.length > 0[\s\S]*?convertAdminSimpleProductToFirstVariant/)
  assert.doesNotMatch(appSource, /adminVarietiesBlocked/)
  assert.match(appSource, /disabled=\{creating\}/)
  assert.doesNotMatch(appSource, /disabled=\{creating \|\| draft\.hasVarieties\}/)
  assert.match(appSource, /adminProductVarieties} \(\{t\.adminVarietyCount\.replace\('\{count\}', String\(totalSavedVarieties\)\)\}\)/)
})

test('database product rows map each flat purchase unit to its matching variety', () => {
  const mapped = attachPurchaseUnitsToVariants([{
    id: 'tomato',
    is_available: true,
    is_archived: false,
    purchase_units: [
      { id: 'parent-kg', variant_id: null, unit_name: 'kg', price: 10, is_active: true, sort_order: 0 },
      { id: 'desi-crate', variant_id: 'desi', unit_name: 'crate', price: 500, is_active: true, sort_order: 1 },
      { id: 'hybrid-crate', variant_id: 'hybrid', unit_name: 'crate', price: 600, is_active: true, sort_order: 1 },
      { id: 'hybrid-kg', variant_id: 'hybrid', unit_name: 'kg', price: 30, is_active: true, sort_order: 0 },
    ],
    variants: [
      { id: 'desi', name_en: 'Desi', sort_order: 1, is_available: true, is_archived: false },
      { id: 'hybrid', name_en: 'Hybrid', sort_order: 0, is_available: true, is_archived: false },
    ],
  }])[0]

  assert.deepEqual(getBuyerVisibleVariants(mapped).map((variant) => variant.name_en), ['Hybrid', 'Desi'])
  assert.deepEqual(getBuyerPurchaseUnits(mapped, 'hybrid').map(({ id, price }) => [id, price]), [
    ['hybrid-kg', 30],
    ['hybrid-crate', 600],
  ])
  assert.deepEqual(getBuyerPurchaseUnits(mapped, 'desi').map(({ id, price }) => [id, price]), [
    ['desi-crate', 500],
  ])
  assert.deepEqual(getBuyerPurchaseUnits(mapped).map((unit) => unit.id), ['parent-kg'])
})

test('parent availability and archive state override varieties and units', () => {
  assert.deepEqual(getBuyerVisibleVariants({ ...tomato, is_available: false }), [])
  assert.deepEqual(getBuyerVisibleVariants({ ...tomato, is_archived: true }), [])
  assert.equal(isBuyerProductVisible({ ...tomato, is_available: false }), false)
  assert.equal(isBuyerProductVisible({ ...tomato, is_archived: true }), false)
})

test('archived or unavailable varieties and inactive units are never selectable', () => {
  const product = {
    ...tomato,
    variants: tomato.variants.map((variant) => ({
      ...variant,
      is_archived: variant.id === 'demo-tomato-hybrid',
      is_available: variant.id !== 'demo-tomato-desi',
      purchase_units: variant.purchase_units.map((unit) => ({ ...unit, is_active: false })),
    })),
  }
  assert.deepEqual(getBuyerVisibleVariants(product), [])
  assert.deepEqual(getBuyerPurchaseUnits(product, 'demo-tomato-hybrid'), [])

  const activeHybrid = {
    ...tomato,
    variants: tomato.variants.map((variant) => variant.id === 'demo-tomato-hybrid'
      ? { ...variant, purchase_units: variant.purchase_units.map((unit, index) => ({ ...unit, is_active: index === 0 })) }
      : variant),
  }
  assert.deepEqual(getBuyerPurchaseUnits(activeHybrid, 'demo-tomato-hybrid').map((unit) => unit.unit_name), ['kg'])
})

test('cart keys keep simple lines compatible and isolate each variety and purchase unit', () => {
  const hybridKey = makeCartLineKey(tomato.id, 'demo-tomato-hybrid', 'demo-hybrid-kg')
  const desiKey = makeCartLineKey(tomato.id, 'demo-tomato-desi', 'demo-desi-kg')
  const cherryKey = makeCartLineKey(tomato.id, 'demo-tomato-cherry', 'demo-cherry-packet')
  assert.equal(hybridKey, 'demo-tomato:demo-tomato-hybrid:demo-hybrid-kg')
  assert.notEqual(hybridKey, desiKey)
  assert.notEqual(desiKey, cherryKey)
  assert.equal(makeCartLineKey('potato', null, 'potato-kg'), 'potato')
  const sameProductLines = new Map([
    [hybridKey, { product_id: tomato.id, variant_id: 'demo-tomato-hybrid', purchase_unit_id: 'demo-hybrid-kg' }],
    [desiKey, { product_id: tomato.id, variant_id: 'demo-tomato-desi', purchase_unit_id: 'demo-desi-kg' }],
  ])
  assert.equal(sameProductLines.size, 2)
  assert.deepEqual(parseCartLine(hybridKey, { product_id: tomato.id, variant_id: 'demo-tomato-hybrid', purchase_unit_id: 'demo-hybrid-kg' }), {
    productId: tomato.id,
    variantId: 'demo-tomato-hybrid',
    purchaseUnitId: 'demo-hybrid-kg',
  })
})

test('checkout verification preserves multiple varieties of the same parent as distinct lines', () => {
  const order = {
    id: 'order-1',
    idempotency_key: 'checkout-1',
    delivery_address_id: 'address-1',
    delivery_window: 'morning',
    payment_method: 'cod',
  }
  const checkout = {
    items: [
      { product_id: tomato.id, variant_id: 'demo-tomato-hybrid', purchase_unit_id: 'demo-hybrid-kg', quantity: 5 },
      { product_id: tomato.id, variant_id: 'demo-tomato-desi', purchase_unit_id: 'demo-desi-kg', quantity: 3 },
      { product_id: tomato.id, variant_id: 'demo-tomato-cherry', purchase_unit_id: 'demo-cherry-packet', quantity: 2 },
    ],
    deliveryAddressId: 'address-1',
    deliveryWindow: 'morning',
    paymentMethod: 'cod',
    idempotencyKey: 'checkout-1',
  }
  const persistedItems = checkout.items.map(({ product_id, variant_id, purchase_unit_id, quantity }) => ({
    product_id,
    variant_id,
    purchase_unit_id,
    quantity,
  }))
  assert.equal(validateCreatedOrderMatchesCheckout(order, checkout, persistedItems), order)
  assert.match(appSource, /variant_id: variantId \|\| null/)
  assert.match(appSource, /purchase_unit_id: cartItem\.purchase_unit_id/)
})

test('buyer and admin variety controls are bilingual and responsive', () => {
  for (const key of [
    'selectVariety',
    'varietyDemoWarning',
    'varietyDemoCheckoutBlocked',
    'adminProductVarieties',
    'adminEnableVarieties',
    'adminVarietiesBlocked',
    'adminParentUnitsRemain',
    'adminParentUnitsRemainLabel',
    'adminNoVarieties',
    'adminRemoveVariety',
    'adminCustomUnit',
    'adminChooseUnit',
    'adminProductDetails',
    'adminMissingVarietyNames',
    'adminVarietiesRequired',
    'adminDuplicateVarieties',
    'adminVarietyUnitsRequired',
    'adminInvalidVarietyUnit',
    'adminDuplicateVarietyUnits',
    'adminInvalidVarietyPrice',
    'adminVarietyActiveUnitRequired',
    'adminRefreshAfterSaveError',
    'adminVariety',
    'adminProductTypeSimple',
    'adminProductTypeVarieties',
    'adminAddVariety',
    'adminVarietyAvailable',
    'adminArchiveVariety',
    'adminRestoreVariety',
    'adminMoveVarietyUp',
    'adminMoveVarietyDown',
    'adminUnitName',
    'adminIndependentPrice',
    'adminUnitActive',
    'adminAddUnit',
    'adminMoveUnitUp',
    'adminMoveUnitDown',
    'adminRemoveNewUnit',
  ]) {
    assert.match(translations, new RegExp(`${key}:`))
    assert.equal((translations.match(new RegExp(`${key}:`, 'g')) || []).length, 2, `${key} should have English and Hindi values`)
    assert.equal(typeof translationMap.en[key], 'string', `${key} should have an English translation`)
    assert.equal(typeof translationMap.hi[key], 'string', `${key} should have a Hindi translation`)
    assert.notEqual(translationMap.en[key], translationMap.hi[key], `${key} should not silently reuse the English string`)
  }
  assert.match(styles, /\.variety-card-grid/)
  assert.match(styles, /\.admin-variety-draft/)
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*\.admin-variety-unit-editor \.admin-unit-row/)
  assert.match(appSource, /aria-pressed=\{isSelected\}/)
  assert.match(appSource, /item\.variant_name \? ` · \$\{item\.variant_name\}` : ''/)
})

test('real admin product form notices and variety editors use full-width grid rows without clipping', () => {
  const demoBanner = styles.match(/^\s*\.demo-mode-banner\s*\{([^}]+)\}/m)?.[1] || ''
  const createForm = styles.match(/\.admin-create-form\s*\{([^}]+)\}/)?.[1] || ''
  const varietiesEditor = styles.match(/^\s*\.admin-varieties-editor\s*\{([^}]+)\}/m)?.[1] || ''
  const feedback = styles.match(/\.admin-create-form > \.auth-feedback\s*\{([^}]+)\}/)?.[1] || ''
  const productControls = styles.match(/\.admin-product-controls\s*\{([^}]+)\}/)?.[1] || ''

  assert.match(demoBanner, /width:\s*100%/)
  assert.match(demoBanner, /min-width:\s*0/)
  assert.match(demoBanner, /max-width:\s*100%/)
  assert.match(demoBanner, /box-sizing:\s*border-box/)
  assert.match(demoBanner, /overflow-wrap:\s*anywhere/)
  assert.match(createForm, /width:\s*100%/)
  assert.match(createForm, /min-width:\s*0/)
  assert.match(varietiesEditor, /width:\s*100%/)
  assert.match(varietiesEditor, /min-width:\s*0/)
  assert.match(productControls, /min-width:\s*0/)
  assert.match(styles, /\.admin-product-controls > \.admin-varieties-editor\s*\{\s*grid-column:\s*1\s*\/\s*-1;/)
  assert.match(styles, /\.admin-create-grid > \*\s*\{\s*min-width:\s*0;\s*\}/)
  assert.match(styles, /\.admin-varieties-editor > \*\s*\{\s*min-width:\s*0;\s*\}/)
  assert.match(feedback, /width:\s*100%/)
  assert.match(feedback, /overflow-wrap:\s*anywhere/)
  assert.match(feedback, /position:\s*static/)
  assert.match(styles, /\.admin-product-card \.auth-feedback\s*\{[^}]*position:\s*static/)
  assert.match(styles, /@media \(max-width: 900px\)[\s\S]*\.admin-unit-row \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(styles, /@media \(max-width: 900px\)[\s\S]*\.admin-product-filters \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/)
  assert.match(styles, /@media \(max-width: 900px\)[\s\S]*\.admin-product-availability-row \{ align-items: flex-start; flex-direction: column; \}/)
  assert.match(appSource, /<form className="form-section admin-create-form"[\s\S]{0,2500}<AdminProductVarietiesEditor/)
  const productEditSource = appSource.slice(appSource.indexOf('function AdminProductsWorkspace'), appSource.indexOf('function AdminPurchaseUnitEditor'))
  assert.doesNotMatch(productEditSource, /hasVarietyData && <div className="demo-mode-banner"/)
  assert.match(productEditSource, /admin-detail-variety-footer/)
  assert.match(productEditSource, /onClick=\{\(\) => void saveVariety\(index\)\}/)
  assert.match(productEditSource, /adminParentUnitsRemain/)
  assert.match(productEditSource, /admin-product-details-grid/)
  assert.match(productEditSource, /confirmProductArchiveChange/)
  const varietyEditorSource = appSource.slice(appSource.indexOf('function AdminProductVarietiesEditor'), appSource.indexOf('function AdminVariantPurchaseUnitEditor'))
  assert.doesNotMatch(varietyEditorSource, /demo-mode-banner|adminVarietiesDemoTitle/)
  assert.doesNotMatch(appSource, /A long green success message should wrap fully instead of overflowing beyond the viewport/)
  assert.match(styles, /@media \(max-width: 720px\)[\s\S]*\.admin-workspace-body \{ display: block/)
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*\.admin-create-grid \{ grid-template-columns: 1fr/)
  assert.doesNotMatch(styles, /\.demo-mode-banner[^}]*overflow:\s*hidden/)
  assert.doesNotMatch(styles, /\.form-section\s*\{[^}]*overflow:\s*hidden/)
  assert.doesNotMatch(styles, /\.cart-list,\s*\.form-section[^{}]*\{\s*overflow:\s*hidden/)
})

test('demo catalogue UI is removed and demo checkout is blocked without sending demo edits to Supabase', () => {
  const shopStart = appSource.indexOf('function Shop(')
  const shopEnd = appSource.indexOf('\nfunction Cart(', shopStart)
  const shopScreen = shopStart >= 0 && shopEnd > shopStart ? appSource.slice(shopStart, shopEnd) : ''
  assert.ok(shopScreen, 'Expected the Shop screen')
  assert.doesNotMatch(shopScreen, /variety-demo-controls|varietyDemoPrompt|varietyDemoStart|varietyDemoPriceNote/)
  assert.doesNotMatch(appSource.slice(appSource.indexOf('function RepeatOrderFeedback'), appSource.indexOf('\nfunction Summary(')), /varietyDemo/)
  assert.match(appSource, /if \(varietyDemoMode\) \{\s*setError\(t\.varietyDemoCheckoutBlocked\)/)
  assert.match(appSource, /disabled=\{varietyDemoMode/)
  const demoStart = appSource.indexOf('function AdminProductVarietiesEditor(')
  const demoEnd = appSource.indexOf('function AdminVariantPurchaseUnitEditor(', demoStart)
  const demoEditor = demoStart >= 0 && demoEnd > demoStart ? appSource.slice(demoStart, demoEnd) : ''
  assert.ok(demoEditor, 'Expected the inline demo variety editor')
  assert.doesNotMatch(demoEditor, /supabase|rpc\(|\.from\(/i)
  assert.match(productService, /admin_create_product_variant/)
  assert.match(productService, /admin_update_product_variant/)
  assert.match(appSource, /await archiveAdminProductVariant\(persistedVariant\.id\)/)
  assert.match(appSource, /await restoreAdminProductVariant\(variant\.id\)/)
  assert.doesNotMatch(appSource, /activeSection === 'varieties-demo'/)
})

test('cart items are not persisted and will be cleared by a browser refresh', () => {
  assert.match(appSource, /const \[cart, setCart\] = useState\(\{\}\)/)
  assert.doesNotMatch(appSource, /localStorage\.(?:getItem|setItem)\(['"]navira-cart/)
  assert.doesNotMatch(appSource, /sessionStorage\.(?:getItem|setItem)\(['"]navira-cart/)
})

test('the Supabase catalogue remains the real-data source and hydrates units onto their varieties', () => {
  assert.match(productService, /\.eq\('is_available', true\)/)
  assert.match(productService, /variants:product_variants/)
  assert.match(productService, /purchase_units:product_purchase_units\([^)]*variant_id/)
  assert.match(productService, /attachPurchaseUnitsToVariants\(data\)/)
  assert.match(productService, /isMissingProductVariantsSchema\(error\)[\s\S]*buyerProductColumnsWithoutVariants/)
  assert.match(productService, /isMissingProductVariantsSchema\(error\)\s*\|\|\s*isMissingProductVariantIdColumn\(error\)/)
  assert.match(productService, /function isMissingProductVariantIdColumn\(error\)/)
  assert.match(orderService, /isMissingOrderVariantColumn\(itemResult\.error\)/)
  assert.match(orderService, /select\('id, order_id, product_id, product_name, product_unit, quantity, unit_price, line_total'\)/)

  for (const fallbackName of ['buyerProductColumnsWithoutVariants', 'adminProductColumnsWithoutVariants']) {
    const projection = productService.match(new RegExp(`const ${fallbackName} = '([^']+)'`))?.[1]
    assert.ok(projection, `Expected the ${fallbackName} projection`)
    assert.match(projection, /product_purchase_units/)
    assert.doesNotMatch(projection, /variant_id/, 'the pre-varieties schema does not have product_purchase_units.variant_id')
  }
  for (const rpcName of [
    'admin_create_product_variant',
    'admin_update_product_variant',
    'admin_archive_product_variant',
    'admin_restore_product_variant',
  ]) {
    assert.match(productService, new RegExp(`${rpcName}`))
  }
})

test('the earlier create_order RPC cannot honor variant checkout lines before the pending migration', () => {
  const bodyFor = (source, functionName) => {
    const start = source.indexOf(`CREATE OR REPLACE FUNCTION public.${functionName}(`)
    const end = source.indexOf('$function$;', start)
    assert.ok(start >= 0 && end > start, `Expected ${functionName} in migration source`)
    return source.slice(start, end)
  }
  const earlierRpc = bodyFor(purchaseUnitMigration, 'create_order')
  const varietiesRpc = bodyFor(varietiesMigration, 'create_order')

  assert.match(earlierRpc, /AS requested\(product_id uuid, purchase_unit_id uuid, quantity numeric\)/)
  assert.match(earlierRpc, /GROUP BY requested\.product_id HAVING count\(\*\) > 1/)
  assert.doesNotMatch(earlierRpc, /requested\.variant_id|variant_name/)
  assert.match(varietiesRpc, /AS requested\(product_id uuid, variant_id uuid, purchase_unit_id uuid, quantity numeric\)/)
  assert.match(varietiesRpc, /requested\.variant_id/)
  assert.match(varietiesRpc, /variant_name/)

  const order = {
    id: 'order-simple',
    idempotency_key: 'simple-checkout',
    delivery_address_id: 'address-1',
    delivery_window: 'morning',
    payment_method: 'cod',
  }
  const simpleCheckout = {
    items: [{ product_id: 'potato', variant_id: null, purchase_unit_id: 'potato-kg', quantity: 2 }],
    deliveryAddressId: 'address-1',
    deliveryWindow: 'morning',
    paymentMethod: 'cod',
    idempotencyKey: 'simple-checkout',
  }
  assert.equal(validateCreatedOrderMatchesCheckout(order, simpleCheckout, [
    { product_id: 'potato', purchase_unit_id: 'potato-kg', quantity: 2 },
  ]), order)
  assert.throws(() => validateCreatedOrderMatchesCheckout({
    ...order,
    idempotency_key: 'variety-checkout',
  }, {
    ...simpleCheckout,
    idempotencyKey: 'variety-checkout',
    items: [{ product_id: 'tomato', variant_id: 'hybrid', purchase_unit_id: 'hybrid-kg', quantity: 2 }],
  }, [
    { product_id: 'tomato', purchase_unit_id: 'hybrid-kg', quantity: 2 },
  ]), /does not match this checkout attempt/)
})

test('model contracts include nullable variant IDs and immutable order snapshots', () => {
  assert.match(modelTypes, /export interface ProductVariant/)
  assert.match(modelTypes, /variant_id: string \| null/)
  assert.match(modelTypes, /export interface CheckoutItemInput/)
  assert.match(modelTypes, /export interface OrderItemSnapshot extends CheckoutItemInput/)
  assert.match(modelTypes, /variant_name: string \| null/)
})
