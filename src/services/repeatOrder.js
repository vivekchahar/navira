import { isValidKgQuantity } from './kgQuantity.js'

function isKilogramUnit(unit) {
  return ['kg', 'kilogram', 'kilograms'].includes(String(unit || '').trim().toLowerCase())
}

export function findMostRecentOrderWithItems(orders) {
  return orders.find((order) => order.items?.length > 0) || null
}

export function preparePreviousOrderCart(order, products) {
  const productsById = new Map(products.map((product) => [product.id, product]))
  const quantitiesByProductId = new Map()
  const skippedProductIds = new Set()
  const skipped = []

  for (const item of order?.items || []) {
    const product = productsById.get(item.product_id)
    const productName = item.product_name || product?.name_en || 'Unknown product'
    const quantity = Number(item.quantity)

    if (
      !product
      || product.is_archived !== false
      || product.is_available !== true
      || !isKilogramUnit(product.unit)
      || !isKilogramUnit(item.product_unit)
      || !isValidKgQuantity(quantity)
    ) {
      if (product) {
        skippedProductIds.add(product.id)
        quantitiesByProductId.delete(product.id)
      }
      skipped.push(productName)
      continue
    }

    if (skippedProductIds.has(product.id)) continue

    const combinedQuantity = (quantitiesByProductId.get(product.id) || 0) + quantity
    if (!isValidKgQuantity(combinedQuantity)) {
      skippedProductIds.add(product.id)
      quantitiesByProductId.delete(product.id)
      skipped.push(productName)
      continue
    }

    quantitiesByProductId.set(product.id, combinedQuantity)
  }

  return { cart: Object.fromEntries(quantitiesByProductId), skipped }
}
