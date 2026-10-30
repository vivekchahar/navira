import { getActivePurchaseUnits, isValidPurchaseUnitQuantity } from './purchaseUnits.js'

export function findMostRecentOrderWithItems(orders) {
  return orders.find((order) => order.items?.length > 0) || null
}

export function preparePreviousOrderCart(order, products) {
  const productsById = new Map(products.map((product) => [product.id, product]))
  const cartByProductId = new Map()
  const skippedProductIds = new Set()
  const skipped = []

  for (const item of order?.items || []) {
    const product = productsById.get(item.product_id)
    const productName = item.product_name || product?.name_en || 'Unknown product'
    const quantity = Number(item.quantity)
    const purchaseUnit = getActivePurchaseUnits(product).find((unit) => (
      item.purchase_unit_id
        ? unit.id === item.purchase_unit_id
        : String(unit.unit_name).trim().toLowerCase() === String(item.product_unit || '').trim().toLowerCase()
    ))

    if (
      !product
      || product.is_archived !== false
      || product.is_available !== true
      || !purchaseUnit
      || !isValidPurchaseUnitQuantity(quantity, purchaseUnit.unit_name)
    ) {
      if (product) {
        skippedProductIds.add(product.id)
        cartByProductId.delete(product.id)
      }
      skipped.push(productName)
      continue
    }

    if (skippedProductIds.has(product.id)) continue

    const previousCartItem = cartByProductId.get(product.id)
    if (previousCartItem && previousCartItem.purchase_unit_id !== purchaseUnit.id) {
      skippedProductIds.add(product.id)
      cartByProductId.delete(product.id)
      skipped.push(productName)
      continue
    }
    const combinedQuantity = (previousCartItem?.quantity || 0) + quantity
    if (!isValidPurchaseUnitQuantity(combinedQuantity, purchaseUnit.unit_name)) {
      skippedProductIds.add(product.id)
      cartByProductId.delete(product.id)
      skipped.push(productName)
      continue
    }

    cartByProductId.set(product.id, { purchase_unit_id: purchaseUnit.id, quantity: combinedQuantity })
  }

  return { cart: Object.fromEntries(cartByProductId), skipped }
}
