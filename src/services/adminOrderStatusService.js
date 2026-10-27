import { ORDER_STATUSES } from './orderStatus.js'

export function createAdminOrderStatusUpdater(rpc) {
  return async function updateAdminOrderStatus(orderId, status) {
    if (typeof orderId !== 'string' || !orderId.trim()) {
      throw new Error('An order ID is required.')
    }
    if (!ORDER_STATUSES.includes(status)) {
      throw new Error('A valid order status is required.')
    }

    const { data, error } = await rpc('admin_update_order_status', {
      p_order_id: orderId,
      p_status: status,
    })

    if (error) {
      throw new Error(`Order status could not be updated: ${error.message}`)
    }

    const result = Array.isArray(data) ? data[0] : data
    if (
      !result
      || result.order_id !== orderId
      || result.order_status !== status
      || typeof result.changed !== 'boolean'
    ) {
      throw new Error('The order status service returned an invalid response.')
    }

    return result
  }
}
