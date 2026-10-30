import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getActivePurchaseUnits,
  getPurchaseUnit,
  isMissingPurchaseUnitSchema,
  isKilogramUnit,
  isValidPurchaseUnitQuantity,
  validatePurchaseUnitDrafts,
  withLegacyPurchaseUnits,
} from '../src/services/purchaseUnits.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const productsService = await readFile(new URL('../src/services/products.js', import.meta.url), 'utf8')
const ordersService = await readFile(new URL('../src/services/orders.js', import.meta.url), 'utf8')

const options = [
  { id: 'katta', unit_name: 'Katta', price: 900, is_active: true, sort_order: 2 },
  { id: 'kg', unit_name: 'kg', price: 20, is_active: true, sort_order: 0 },
  { id: 'crate', unit_name: 'Crate', price: 500, is_active: false, sort_order: 1 },
]

test('buyer unit options include active entries in admin-defined order only', () => {
  const product = { purchase_units: options }
  assert.deepEqual(getActivePurchaseUnits(product).map(({ id }) => id), ['kg', 'katta'])
  assert.equal(getPurchaseUnit(product, 'crate'), null)
  assert.equal(getPurchaseUnit(product, 'katta')?.price, 900)
})

test('missing purchase-unit schema falls back to existing kg listings without hiding other errors', () => {
  const [legacyKg, legacyCrate] = withLegacyPurchaseUnits([
    { id: 'tomato', unit: 'kg', price: 20, is_available: true },
    { id: 'crate-only', unit: 'crate', price: 500, is_available: true },
  ])
  assert.equal(legacyKg.uses_legacy_purchase_units, true)
  assert.equal(getActivePurchaseUnits(legacyKg)[0].unit_name, 'kg')
  assert.deepEqual(getActivePurchaseUnits(legacyCrate), [])
  assert.equal(isMissingPurchaseUnitSchema({ code: 'PGRST205', message: 'Table not found' }), true)
  assert.equal(isMissingPurchaseUnitSchema({ code: '42501', message: 'permission denied' }), false)
  assert.match(productsService, /legacyBuyerProductColumns/)
  assert.match(productsService, /export async function getAdminProducts\(\)[\s\S]*isMissingPurchaseUnitSchema\(error\)/)
  assert.match(ordersService, /isMissingPurchaseUnitColumn/)
  assert.match(appSource, /uses_legacy_purchase_units[\s\S]*purchase_unit_id/)
})

test('quantity precision follows the selected unit', () => {
  assert.equal(isKilogramUnit(' Kilograms '), true)
  assert.equal(isValidPurchaseUnitQuantity('1.125', 'kg'), true)
  assert.equal(isValidPurchaseUnitQuantity('1.1255', 'kg'), false)
  assert.equal(isValidPurchaseUnitQuantity('2', 'crate'), true)
  assert.equal(isValidPurchaseUnitQuantity('2.5', 'crate'), false)
  assert.equal(isValidPurchaseUnitQuantity('1e2', 'crate'), false)
})

test('unit draft validation preserves independent prices and enforces one active option', () => {
  const result = validatePurchaseUnitDrafts([
    { id: 'kg', unit_name: 'kg', price: '20', is_active: true },
    { id: 'crate', unit_name: 'Crate', price: '500', is_active: true },
    { unit_name: 'Katta', price: '900', is_active: false },
  ])
  assert.equal(result.error, undefined)
  assert.deepEqual(result.value.map(({ unit_name, price, is_active, sort_order }) => ({ unit_name, price, is_active, sort_order })), [
    { unit_name: 'kg', price: 20, is_active: true, sort_order: 0 },
    { unit_name: 'Crate', price: 500, is_active: true, sort_order: 1 },
    { unit_name: 'Katta', price: 900, is_active: false, sort_order: 2 },
  ])
  assert.match(validatePurchaseUnitDrafts([{ unit_name: 'kg', price: '20', is_active: false }]).error, /at least one/i)
  assert.match(validatePurchaseUnitDrafts([{ unit_name: 'kg', price: '1.001', is_active: true }]).error, /two decimal/i)
})

test('admin product writes use protected multi-unit RPCs and buyer controls submit the selected unit', () => {
  assert.match(productsService, /admin_create_product_with_units/)
  assert.match(productsService, /admin_save_product_purchase_units/)
  assert.match(productsService, /admin_update_product_availability/)
  assert.match(appSource, /purchase_unit_id: cartItem\.purchase_unit_id/)
  assert.match(appSource, /<PurchaseUnitOptions/)
})
