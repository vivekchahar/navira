const MAX_ORDER_QUANTITY_KG = 10000
const kgQuantityPattern = /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/

export function isValidKgQuantity(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return false

  const quantityText = String(value).trim()
  if (!kgQuantityPattern.test(quantityText)) return false

  const quantity = Number(quantityText)
  return Number.isFinite(quantity) && quantity > 0 && quantity <= MAX_ORDER_QUANTITY_KG
}
