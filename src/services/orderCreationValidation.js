import { normalizeDeliveryInstruction } from './deliveryWindows.js'

export function validateCreatedOrderMatchesCheckout(order, checkout, orderItems) {
  const expectedDeliveryInstruction = checkout.deliveryWindow === 'custom'
    ? normalizeDeliveryInstruction(checkout.deliveryInstruction)
    : null
  const actualDeliveryInstruction = typeof order?.delivery_instruction === 'string'
    ? normalizeDeliveryInstruction(order.delivery_instruction)
    : null

  if (
    !order
    || !order.id
    || order.idempotency_key !== checkout.idempotencyKey
    || order.delivery_address_id !== checkout.deliveryAddressId
    || order.delivery_window !== checkout.deliveryWindow
    || actualDeliveryInstruction !== expectedDeliveryInstruction
    || order.payment_method !== checkout.paymentMethod
    || !Array.isArray(orderItems)
  ) {
    throw new Error('The order service returned an order that does not match this checkout attempt.')
  }

  const normalizeItems = (items) => items
    .map((item) => {
      const baseItem = [item.product_id, item.purchase_unit_id, Number(item.quantity)]
      if (item.variant_id != null || item.variant_name != null) {
        return [item.product_id, item.variant_id ?? '', item.purchase_unit_id, Number(item.quantity)]
      }
      return baseItem
    })
    .sort((left, right) => {
      const leftId = String(left[0])
      const rightId = String(right[0])
      const leftVariantId = String(left[1] ?? '')
      const rightVariantId = String(right[1] ?? '')
      const leftUnitId = String(left[left.length - 2] ?? '')
      const rightUnitId = String(right[right.length - 2] ?? '')
      const leftQuantity = Number(left[left.length - 1])
      const rightQuantity = Number(right[right.length - 1])

      return leftId.localeCompare(rightId)
        || leftVariantId.localeCompare(rightVariantId)
        || leftUnitId.localeCompare(rightUnitId)
        || leftQuantity - rightQuantity
    })
  const actualItems = normalizeItems(orderItems)
  const requestedItems = normalizeItems(checkout.items)

  if (
    actualItems.length !== requestedItems.length
    || actualItems.some((actualItem, index) => {
      const requestedItem = requestedItems[index] || []
      const actualVariant = actualItem[1] ?? ''
      const requestedVariant = requestedItem[1] ?? ''
      const actualUnit = actualItem[actualItem.length - 2] ?? ''
      const requestedUnit = requestedItem[requestedItem.length - 2] ?? ''
      const actualQuantity = Number(actualItem[actualItem.length - 1])
      const requestedQuantity = Number(requestedItem[requestedItem.length - 1])

      return actualItem[0] !== requestedItem[0]
        || String(actualVariant) !== String(requestedVariant)
        || String(actualUnit) !== String(requestedUnit)
        || !Number.isFinite(actualQuantity)
        || actualQuantity !== requestedQuantity
    })
  ) {
    throw new Error('The order service returned an order that does not match this checkout attempt.')
  }

  return order
}
