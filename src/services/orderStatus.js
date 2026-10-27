export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'cancelled',
]

const TERMINAL_ORDER_STATUSES = new Set(['delivered', 'cancelled'])

const STATUS_TRANSLATION_KEYS = {
  pending: 'statusPending',
  confirmed: 'statusConfirmed',
  preparing: 'adminOrderStatusPreparing',
  ready: 'adminOrderStatusReady',
  out_for_delivery: 'adminOrderStatusOutForDelivery',
  delivered: 'statusDelivered',
  cancelled: 'statusCancelled',
}

export function isTerminalOrderStatus(status) {
  return TERMINAL_ORDER_STATUSES.has(status)
}

export function getAdminOrderStatusLabel(status, t) {
  return t[STATUS_TRANSLATION_KEYS[status]] || status
}
