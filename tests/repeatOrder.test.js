import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { clearCheckoutAttempt, prepareCheckoutAttempt } from '../src/services/checkoutAttempt.js'
import {
  findMostRecentOrderWithItems,
  preparePreviousOrderCart,
} from '../src/services/repeatOrder.js'

const ordersService = await readFile(new URL('../src/services/orders.js', import.meta.url), 'utf8')
const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const translations = await readFile(new URL('../src/i18n/translations.js', import.meta.url), 'utf8')
const repeatHandler = appSource.match(/const repeatPreviousOrder = async \(selectedOrderId = null\) => \{([\s\S]*?)\n  \}/)?.[1] || ''
const homeScreen = appSource.slice(
  appSource.indexOf('function Home('),
  appSource.indexOf('\nfunction HomeProductCard'),
)
const ordersScreen = appSource.slice(
  appSource.indexOf('function Orders('),
  appSource.indexOf('\nfunction emptyProductRequestDraft'),
)

test('repeat order loads the newest buyer-scoped order with its saved product IDs and quantities', () => {
  const newest = {
    id: 'newest-order',
    items: [{ product_id: 'product-a', product_name: 'Potato', product_unit: 'kg', quantity: 12 }],
  }
  const older = {
    id: 'older-order',
    items: [{ product_id: 'product-b', product_name: 'Onion', product_unit: 'kg', quantity: 3 }],
  }

  assert.equal(findMostRecentOrderWithItems([newest, older]), newest)
  assert.match(ordersService, /\.order\('created_at', \{ ascending: false \}\)/)
  assert.match(ordersService, /getMostRecentBuyerOrderWithItems\(\)[\s\S]*getBuyerOrders\(\)[\s\S]*findMostRecentOrderWithItems\(orders\)/)
  assert.match(ordersService, /product_id, purchase_unit_id, product_name, product_unit, quantity/)
  assert.doesNotMatch(ordersService.match(/export async function getBuyerOrders\(\)[\s\S]*?export async function getMostRecentBuyerOrderWithItems/)?.[0] || '', /\.eq\(['"]buyer_id['"]/)
})

test('repeat order only adds the matching available, unarchived active purchase unit', () => {
  const order = {
    items: [
      { product_id: 'available', purchase_unit_id: 'available-kg', product_name: 'Potato', product_unit: 'kg', quantity: 12.5 },
      { product_id: 'available', purchase_unit_id: 'available-kg', product_name: 'Potato', product_unit: 'kg', quantity: 1.5 },
      { product_id: 'unavailable', purchase_unit_id: 'unavailable-kg', product_name: 'Onion', product_unit: 'kg', quantity: 4 },
      { product_id: 'archived', purchase_unit_id: 'archived-kg', product_name: 'Tomato', product_unit: 'kg', quantity: 2 },
      { product_id: 'changed-unit', purchase_unit_id: 'changed-kg', product_name: 'Banana', product_unit: 'kg', quantity: 3 },
      { product_id: 'missing', product_name: 'Old product name', product_unit: 'kg', quantity: 1 },
    ],
  }
  const products = [
    { id: 'available', is_available: true, is_archived: false, purchase_units: [{ id: 'available-kg', unit_name: 'kg', is_active: true }] },
    { id: 'unavailable', is_available: false, is_archived: false, purchase_units: [{ id: 'unavailable-kg', unit_name: 'kg', is_active: true }] },
    { id: 'archived', is_available: true, is_archived: true, purchase_units: [{ id: 'archived-kg', unit_name: 'kg', is_active: true }] },
    { id: 'changed-unit', is_available: true, is_archived: false, purchase_units: [{ id: 'changed-crate', unit_name: 'crate', is_active: true }] },
    { id: 'substitute-name-match', name_en: 'Old product name', is_available: true, is_archived: false, purchase_units: [{ id: 'substitute-kg', unit_name: 'kg', is_active: true }] },
  ]

  assert.deepEqual(preparePreviousOrderCart(order, products), {
    cart: { available: { purchase_unit_id: 'available-kg', quantity: 14 } },
    skipped: ['Onion', 'Tomato', 'Banana', 'Old product name'],
  })
})

test('no previous order returns an empty result without inventing sample items', () => {
  assert.equal(findMostRecentOrderWithItems([]), null)
  assert.equal(findMostRecentOrderWithItems([{ id: 'empty', items: [] }]), null)
  assert.doesNotMatch(appSource, /demoPreviousOrder/)
  assert.match(appSource, /phase: 'empty'/)
  assert.match(translations, /noPreviousOrder:/)
  assert.match(ordersScreen, /!loading && !error && !orders\.length/)
  assert.match(ordersScreen, /t\.noPreviousOrder/)
  assert.doesNotMatch(ordersScreen.match(/!loading && !error && !orders\.length[\s\S]*?<\/div>\s*\)/)?.[0] || '', /repeatPreviousOrder/)
})

test('Home retains its authenticated repeat action and My Orders renders an action inside each order card', () => {
  assert.match(homeScreen, /\{session && <button className="home-repeat-action"/)
  assert.match(homeScreen, /onClick=\{repeatPreviousOrder\}/)
  assert.match(ordersScreen, /orders\.map\(\(order\) => \([\s\S]*?className="order-card-actions"[\s\S]*?onClick=\{\(\) => repeatPreviousOrder\(order\.id\)\}[\s\S]*?onClick=\{\(\) => navigate\(`order-detail\/\$\{order\.id\}`\)\}/)
  assert.match(appSource, /portalRoute === 'orders' && <Orders[\s\S]*repeatPreviousOrder=\{repeatPreviousOrder\}/)
  assert.match(ordersScreen, /disabled=\{repeatOrderStatus\.phase === 'loading'\}/)
  assert.match(ordersScreen, /t\.repeatOrderButton/)
})

test('each My Orders card repeats its own saved product IDs and quantities', () => {
  const orderA = {
    id: 'order-a',
    items: [{ product_id: 'product-a', product_name: 'Potato', product_unit: 'kg', quantity: 4 }],
  }
  const orderB = {
    id: 'order-b',
    items: [{ product_id: 'product-b', product_name: 'Onion', product_unit: 'kg', quantity: 9 }],
  }
  const catalogue = [
    { id: 'product-a', is_available: true, is_archived: false, purchase_units: [{ id: 'product-a-kg', unit_name: 'kg', is_active: true }] },
    { id: 'product-b', is_available: true, is_archived: false, purchase_units: [{ id: 'product-b-kg', unit_name: 'kg', is_active: true }] },
  ]
  const orderLoader = repeatHandler.match(/if \(selectedOrderId\) \{([\s\S]*?)\n      \} else/)?.[1] || ''

  assert.deepEqual(preparePreviousOrderCart(orderA, catalogue).cart, { 'product-a': { purchase_unit_id: 'product-a-kg', quantity: 4 } })
  assert.deepEqual(preparePreviousOrderCart(orderB, catalogue).cart, { 'product-b': { purchase_unit_id: 'product-b-kg', quantity: 9 } })
  assert.match(orderLoader, /getBuyerOrder\(selectedOrderId\)/)
  assert.match(orderLoader, /selectedOrder\.order\.id !== selectedOrderId/)
  assert.match(ordersService, /\.eq\('id', orderId\)\s*\.maybeSingle\(\)/)
})

test('My Orders shows its empty state without per-order buttons when there are no orders', () => {
  const emptyOrdersState = ordersScreen.match(/!loading && !error && !orders\.length && \([\s\S]*?<\/div>\s*\)/)?.[0] || ''
  assert.match(emptyOrdersState, /t\.noPreviousOrder/)
  assert.doesNotMatch(emptyOrdersState, /repeatPreviousOrder|repeatOrderButton/)
})

test('repeat action reports loading and errors and stops at cart review without submitting checkout', () => {
  assert.match(repeatHandler, /setRepeatOrderStatus\(\{ phase: 'loading'/)
  assert.match(repeatHandler, /catch \(repeatError\)/)
  assert.match(repeatHandler, /setRepeatOrderStatus\(\{\s*phase: 'error'/)
  assert.match(repeatHandler, /orderId: selectedOrderId/)
  assert.match(repeatHandler, /selectedOrder\.order\.id !== selectedOrderId/)
  assert.match(repeatHandler, /navigate\('cart'\)/)
  assert.match(repeatHandler, /clearCheckoutAttempt\(window\.sessionStorage, `navira-checkout:\$\{buyerId\}`\)/)
  assert.doesNotMatch(repeatHandler, /createOrder\(|navigate\('checkout'\)|idempotencyKey|prepareCheckoutAttempt/)
  assert.match(appSource, /repeatOrderStatus\.phase === 'loading'/)
  assert.match(appSource, /role="status">\{t\.repeatOrderLoading\}/)
  assert.match(translations, /repeatOrderSkipped:/)
})

test('repeating an order clears a stale checkout key so the reviewed cart gets a fresh attempt', () => {
  const values = new Map([['navira-checkout:buyer-1', JSON.stringify({
    checkoutSignature: 'same-signature',
    idempotencyKey: 'old-order-key',
  })]])
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }

  clearCheckoutAttempt(storage, 'navira-checkout:buyer-1')
  const newAttempt = prepareCheckoutAttempt({
    storage,
    storageKey: 'navira-checkout:buyer-1',
    checkoutSignature: 'same-signature',
    createIdempotencyKey: () => 'new-order-key',
  })

  assert.equal(newAttempt.idempotencyKey, 'new-order-key')
})
