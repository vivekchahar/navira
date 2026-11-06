import { getActivePurchaseUnits, getProductVariant, getVariantPurchaseUnits, isValidPurchaseUnitQuantity, makeCartLineKey } from './purchaseUnits.js'

export function findMostRecentOrderWithItems(orders) {
  return orders.find((order) => order.items?.length > 0) || null
}

export function preparePreviousOrderCart(order, products) {
  const productsById = new Map(products.map((product) => [product.id, product]))
  const cartByProductId = new Map()
  const cartByVariantKey = new Map()
  const skippedProductIds = new Set()
  const skipped = []

  for (const item of order?.items || []) {
    const product = productsById.get(item.product_id)
    const productName = item.product_name || product?.name_en || 'Unknown product'
    const quantity = Number(item.quantity)
    const variantId = item.variant_id ?? null
    const variant = variantId ? getProductVariant(product, variantId) : null

    if (product && Array.isArray(product.variants) && product.variants.length > 0 && !variantId) {
      skipped.push(productName)
      skippedProductIds.add(product.id)
      continue
    }

    const purchaseUnits = variantId ? getVariantPurchaseUnits(product, variantId) : getActivePurchaseUnits(product)
    const purchaseUnit = purchaseUnits.find((unit) => (
      item.purchase_unit_id
        ? unit.id === item.purchase_unit_id
        : String(unit.unit_name).trim().toLowerCase() === String(item.product_unit || '').trim().toLowerCase()
    ))

    if (
      !product
      || product.is_archived !== false
      || product.is_available !== true
      || (variantId && (!variant || variant.is_archived || variant.is_available !== true))
      || !purchaseUnit
      || !isValidPurchaseUnitQuantity(quantity, purchaseUnit.unit_name)
    ) {
      if (product) {
        skippedProductIds.add(product.id)
        cartByProductId.delete(product.id)
        cartByVariantKey.delete(makeCartLineKey(product.id, variantId, purchaseUnit?.id || item.purchase_unit_id))
      }
      skipped.push(productName)
      continue
    }

    if (skippedProductIds.has(product.id)) continue

    const cartKey = variantId ? makeCartLineKey(product.id, variantId, purchaseUnit.id) : product.id
    const previousCartItem = variantId ? cartByVariantKey.get(cartKey) : cartByProductId.get(product.id)
    if (previousCartItem && previousCartItem.purchase_unit_id !== purchaseUnit.id) {
      skippedProductIds.add(product.id)
      if (variantId) {
        cartByVariantKey.delete(cartKey)
      } else {
        cartByProductId.delete(product.id)
      }
      skipped.push(productName)
      continue
    }

    const combinedQuantity = (previousCartItem?.quantity || 0) + quantity
    if (!isValidPurchaseUnitQuantity(combinedQuantity, purchaseUnit.unit_name)) {
      skippedProductIds.add(product.id)
      if (variantId) {
        cartByVariantKey.delete(cartKey)
      } else {
        cartByProductId.delete(product.id)
      }
      skipped.push(productName)
      continue
    }

    if (variantId) {
      cartByVariantKey.set(cartKey, {
        product_id: product.id,
        variant_id: variantId,
        purchase_unit_id: purchaseUnit.id,
        quantity: combinedQuantity,
      })
    } else {
      cartByProductId.set(product.id, { purchase_unit_id: purchaseUnit.id, quantity: combinedQuantity })
    }
  }

  return { cart: Object.fromEntries(new Map([...cartByProductId, ...cartByVariantKey])), skipped }
}
