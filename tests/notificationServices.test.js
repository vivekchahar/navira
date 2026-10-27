import assert from 'node:assert/strict'
import test from 'node:test'
import { ORDER_STATUSES, isTerminalOrderStatus } from '../src/services/orderStatus.js'
import { createAdminOrderStatusUpdater } from '../src/services/adminOrderStatusService.js'
import { createNotificationService } from '../src/services/notificationServiceCore.js'

test('admin order status service calls the update RPC with only order ID and target status', async () => {
  let call
  const updateStatus = createAdminOrderStatusUpdater(async (...args) => {
    call = args
    return { data: [{ order_id: 'order-1', order_status: 'preparing', changed: true }], error: null }
  })

  const result = await updateStatus('order-1', 'preparing')
  assert.deepEqual(call, ['admin_update_order_status', {
    p_order_id: 'order-1',
    p_status: 'preparing',
  }])
  assert.deepEqual(result, { order_id: 'order-1', order_status: 'preparing', changed: true })
})

test('admin order status service fails on invalid input, RPC errors, and malformed responses', async () => {
  const updateStatus = createAdminOrderStatusUpdater(async () => ({ data: null, error: new Error('denied') }))
  await assert.rejects(() => updateStatus('', 'ready'), /order ID/i)
  await assert.rejects(() => updateStatus('order-1', 'unknown'), /status/i)
  await assert.rejects(() => updateStatus('order-1', 'ready'), /denied/)

  const malformedUpdater = createAdminOrderStatusUpdater(async () => ({ data: [], error: null }))
  await assert.rejects(() => malformedUpdater('order-1', 'ready'), /invalid response/i)
})

test('known order statuses and terminal states match the confirmed workflow', () => {
  assert.deepEqual(ORDER_STATUSES, [
    'pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled',
  ])
  assert.equal(isTerminalOrderStatus('delivered'), true)
  assert.equal(isTerminalOrderStatus('cancelled'), true)
  assert.equal(isTerminalOrderStatus('ready'), false)
})

test('notification service lists, counts, and marks only through authenticated RPC contracts', async () => {
  const calls = []
  const service = createNotificationService(async (...args) => {
    calls.push(args)
    if (args[0] === 'list_my_notifications') {
      return { data: [{ id: 'notification-1', read_at: null }], error: null }
    }
    if (args[0] === 'get_my_unread_notification_count') return { data: 1, error: null }
    if (args[0] === 'mark_notification_read') return { data: true, error: null }
    return { data: 1, error: null }
  })

  assert.deepEqual(await service.list(), [{ id: 'notification-1', read_at: null }])
  assert.equal(await service.getUnreadCount(), 1)
  assert.equal(await service.markRead('notification-1'), true)
  assert.equal(await service.markAllRead(), 1)
  assert.deepEqual(calls, [
    ['list_my_notifications', { p_limit: 50, p_offset: 0 }],
    ['get_my_unread_notification_count'],
    ['mark_notification_read', { p_notification_id: 'notification-1' }],
    ['mark_all_notifications_read'],
  ])
})

test('notification service surfaces errors and rejects invalid RPC response shapes', async () => {
  const failure = createNotificationService(async () => ({ data: null, error: new Error('expired') }))
  await assert.rejects(() => failure.list(), /expired/)
  await assert.rejects(() => failure.getUnreadCount(), /expired/)
  await assert.rejects(() => failure.markRead('notification-1'), /expired/)
  await assert.rejects(() => failure.markAllRead(), /expired/)

  const invalidCount = createNotificationService(async () => ({ data: 'not-a-count', error: null }))
  await assert.rejects(() => invalidCount.getUnreadCount(), /invalid .*count/i)
})
