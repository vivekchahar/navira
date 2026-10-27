export function validateCreatedOrderMatchesCheckout(order, checkout, orderItems) {
  if (
    !order
    || !order.id
    || order.idempotency_key !== checkout.idempotencyKey
    || order.delivery_address_id !== checkout.deliveryAddressId
    || order.delivery_window !== checkout.deliveryWindow
    || order.payment_method !== checkout.paymentMethod
    || !Array.isArray(orderItems)
  ) {
    throw new Error('The order service returned an order that does not match this checkout attempt.')
  }

  const normalizeItems = (items) => items
    .map((item) => [item.product_id, Number(item.quantity)])
    .sort(([leftId], [rightId]) => String(leftId).localeCompare(String(rightId)))
  const actualItems = normalizeItems(orderItems)
  const requestedItems = normalizeItems(checkout.items)

  if (
    actualItems.length !== requestedItems.length
    || actualItems.some(([productId, quantity], index) => (
      productId !== requestedItems[index][0]
      || !Number.isFinite(quantity)
      || quantity !== requestedItems[index][1]
    ))
  ) {
    throw new Error('The order service returned an order that does not match this checkout attempt.')
  }

  return order
}
