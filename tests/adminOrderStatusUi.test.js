import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { translations } from '../src/i18n/translations.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const controlSource = await readFile(
  new URL('../src/components/AdminOrderStatusControl.jsx', import.meta.url),
  'utf8',
)
const adminOrdersSource = await readFile(
  new URL('../src/services/adminOrders.js', import.meta.url),
  'utf8',
)
const ordersServiceSource = await readFile(
  new URL('../src/services/orders.js', import.meta.url),
  'utf8',
)

test('admin status control separates explicit save from status filtering and offers known states', () => {
  assert.match(controlSource, /t\.adminOrderStatusManagement/)
  assert.match(controlSource, /t\.adminOrderStatusSave/)
  assert.match(controlSource, /ORDER_STATUSES\.map/)
  assert.match(controlSource, /saveStatus\(order\.id, targetStatus\)/)
  assert.match(appSource, /onChange=\{\(event\) => setOrderStatus\(event\.target\.value\)\}/)
  assert.match(appSource, /saveStatus=\{updateAdminOrderStatus\}/)
})

test('terminal statuses do not render a status mutation control', () => {
  assert.match(controlSource, /isTerminalOrderStatus\(order\.order_status\)/)
  assert.match(controlSource, /if \(terminal\) \{[\s\S]*t\.adminOrderTerminalStatus[\s\S]*return \(/)
  assert.match(controlSource, /savingRef\.current \|\| terminal/)
})

test('local admin order status writes use the authenticated RPC path, not direct table updates', () => {
  assert.match(adminOrdersSource, /createAdminOrderStatusUpdater\(\(\.\.\.args\) => supabase\.rpc\(\.\.\.args\)\)/)
  assert.match(adminOrdersSource, /export const updateAdminOrderStatus = updateOrderStatus/)
  assert.match(ordersServiceSource, /\.from\('orders'\)/)
  assert.doesNotMatch(ordersServiceSource, /\.update\s*\(/)
  assert.doesNotMatch(adminOrdersSource, /supabase\.from\(['"]orders['"]\)[\s\S]*?\.update\(/)
})

test('buyer notification UI loads RPC data, reports failures, and wires read actions', () => {
  assert.match(appSource, /Promise\.all\(\[\s*getMyNotifications\(\),\s*getMyUnreadNotificationCount\(\)\s*\]\)/)
  assert.match(appSource, /setNotificationsLoading\(Boolean\(notificationUserId\)\)/)
  assert.match(appSource, /setNotificationsError\(`\$\{t\.notificationsLoadError\}/)
  assert.match(appSource, /markMyNotificationRead\(notificationId\)/)
  assert.match(appSource, /markAllMyNotificationsRead\(\)/)
  assert.match(appSource, /onClick=\{\(\) => void markNotificationRead\(notification\.id\)\}/)
  assert.match(appSource, /onClick=\{markAllNotificationsRead\}/)
  assert.match(appSource, /notificationActionId\) \|\| markingAllNotifications/)
  assert.match(appSource, /markingAllNotifications\s*\|\|\s*notificationCountOwnerId !== notificationUserId\s*\|\|\s*unreadNotificationCount === 0/)
  assert.match(appSource, /role="alert">\{activeNotificationsError\}/)
  assert.match(appSource, /notificationsRetry/)
})

test('status-update and notification interface strings exist in English and Hindi', () => {
  for (const key of [
    'adminOrderStatusManagement',
    'adminOrderStatusSaveSuccess',
    'adminOrderTerminalStatus',
    'notificationsLoading',
    'notificationsLoadError',
    'notificationsMarkAllRead',
    'notificationOrderStatus',
    'notificationProductRequest',
  ]) {
    assert.ok(translations.en[key], `Missing English ${key}`)
    assert.ok(translations.hi[key], `Missing Hindi ${key}`)
  }
})
