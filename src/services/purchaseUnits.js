export function isKilogramUnit(unit) {
  return ['kg', 'kilogram', 'kilograms'].includes(String(unit || '').trim().toLowerCase())
}

export function getActivePurchaseUnits(product) {
  return (product?.purchase_units || [])
    .filter((unit) => unit.is_active === true)
    .slice()
    .sort((left, right) => Number(left.sort_order) - Number(right.sort_order))
}

export function getPurchaseUnit(product, unitId) {
  return getActivePurchaseUnits(product).find((unit) => unit.id === unitId) || null
}

export function withLegacyPurchaseUnits(products) {
  return (products || []).map((product) => {
    const unitName = String(product.unit || 'kg').trim() || 'kg'
    const isLegacyKgUnit = isKilogramUnit(unitName)
    return {
      ...product,
      uses_legacy_purchase_units: true,
      purchase_units: [{
        id: `legacy-${product.id}`,
        product_id: product.id,
        unit_name: unitName,
        price: product.price,
        is_active: isLegacyKgUnit,
        sort_order: 0,
        is_legacy: true,
      }],
    }
  })
}

export function isValidPurchaseUnitQuantity(value, unitName) {
  if (isKilogramUnit(unitName)) {
    const text = String(value ?? '').trim()
    if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(text)) return false
    const quantity = Number(text)
    return Number.isFinite(quantity) && quantity > 0 && quantity <= 10000
  }

  const quantityText = String(value ?? '').trim()
  if (!/^\d+$/.test(quantityText)) return false
  const quantity = Number(quantityText)
  return Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 10000
}

export function validatePurchaseUnitDrafts(units) {
  if (!Array.isArray(units) || units.length === 0) {
    return { error: 'At least one purchase unit is required.' }
  }

  const normalized = []
  const names = new Set()
  for (const [index, unit] of units.entries()) {
    const unitName = String(unit?.unit_name || '').trim()
    const priceText = String(unit?.price ?? '').trim()
    const price = priceText ? Number(priceText) : Number.NaN
    const normalizedName = unitName.toLowerCase()

    if (!unitName || unitName.length > 40 || names.has(normalizedName)) {
      return { error: 'Purchase-unit names must be unique and between 1 and 40 characters.' }
    }
    if (!Number.isFinite(price) || price <= 0 || price > 10000000 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-8) {
      return { error: 'Each independent unit price must be greater than 0 and have no more than two decimal places.' }
    }

    names.add(normalizedName)
    normalized.push({
      option_id: unit.id || null,
      unit_name: unitName,
      price,
      is_active: Boolean(unit.is_active),
      sort_order: index,
    })
  }

  if (!normalized.some((unit) => unit.is_active)) {
    return { error: 'Keep at least one purchase unit active.' }
  }

  return { value: normalized }
}

export function isMissingPurchaseUnitSchema(error) {
  const message = String(error?.message || '')
  return ['42P01', 'PGRST200', 'PGRST205'].includes(error?.code)
    || /product_purchase_units[\s\S]*(does not exist|not found|schema cache|relationship)/i.test(message)
    || /relationship[\s\S]*product_purchase_units[\s\S]*schema cache/i.test(message)
}