import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const ordersService = await readFile(new URL('../src/services/orders.js', import.meta.url), 'utf8')
const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const translations = await readFile(new URL('../src/i18n/translations.js', import.meta.url), 'utf8')
const historyScreen = appSource.slice(
  appSource.indexOf('function Orders('),
  appSource.indexOf('\nfunction emptyProductRequestDraft'),
)
const detailScreen = appSource.slice(
  appSource.indexOf('function OrderDetail('),
  appSource.indexOf('\nfunction ProfessionalView'),
)

test('buyer order service scopes order details and item reads by order UUID', () => {
  assert.match(ordersService, /\.eq\('id', orderId\)\s*\.maybeSingle\(\)/)
  assert.match(ordersService, /\.eq\('order_id', order\.id\)/)
  assert.match(ordersService, /\.in\('order_id', orders\.map\(\(order\) => order\.id\)\)/)
})

test('buyer order history shows actual order fields, date, total, and UUID detail links', () => {
  assert.match(historyScreen, /getBuyerOrders\(\)/)
  assert.match(historyScreen, /getBuyerFacingOrderNumber\(order\)/)
  assert.match(historyScreen, /translateOrderValue\(order\.order_status, t, 'status'\)/)
  assert.match(historyScreen, /translateOrderValue\(order\.payment_status, t, 'payment'\)/)
  assert.match(historyScreen, /formatProductRequestDate\(order\.created_at, language\)/)
  assert.match(historyScreen, /formatPrice\(order\.total, language\)/)
  assert.match(historyScreen, /navigate\(`order-detail\/\$\{order\.id\}`\)/)
  assert.match(historyScreen, /onClick=\{reloadOrders\}/)
})

test('buyer order history and details expose loading, empty or not-found, error, and retry states', () => {
  assert.match(historyScreen, /role="status">\{t\.ordersLoading\}/)
  assert.match(historyScreen, /!loading && !error && !orders\.length/)
  assert.match(historyScreen, /role="alert">\{error\}/)
  assert.match(historyScreen, /setReloadKey\(\(current\) => current \+ 1\)/)
  assert.match(detailScreen, /role="status">\{t\.orderLoading\}/)
  assert.match(detailScreen, /error \|\| t\.orderNotFound/)
  assert.match(detailScreen, /setReloadKey\(\(current\) => current \+ 1\)/)
  assert.match(detailScreen, /onClick=\{reloadOrder\}/)
  assert.match(translations, /ordersRetry: 'Retry loading orders'/)
  assert.match(translations, /orderDetailsRetry: 'Retry loading order'/)
  assert.match(translations, /ordersRefresh: 'Refresh orders'/)
  assert.match(translations, /orderDetailsRefresh: 'Refresh status'/)
  assert.match(translations, /ordersRetry: 'ऑर्डर फिर से लोड करें'/)
  assert.match(translations, /orderDetailsRetry: 'ऑर्डर फिर से लोड करें'/)
})

test('buyer tracking displays the returned order status and payment status', () => {
  assert.match(detailScreen, /translateOrderValue\(order\.order_status, t, 'status'\)/)
  assert.match(detailScreen, /translateOrderValue\(order\.payment_status, t, 'payment'\)/)
  assert.doesNotMatch(detailScreen, /statusPending|statusPreparing|out_for_delivery/)
})
