export function getProductVariants(product) {
  const variants = Array.isArray(product?.variants)
    ? product.variants
    : Array.isArray(product?.product_variants)
      ? product.product_variants
      : []

  return variants
    .filter((variant) => variant && typeof variant === 'object')
    .slice()
    .sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || String(left.name_en || '').localeCompare(String(right.name_en || ''))
    ))
}

export async function saveAdminProductVariant(product, variantDraft, { update, convert, create }) {
  if (variantDraft?.id) return update(variantDraft)

  const persistedVariants = getProductVariants(product)
  const hasParentUnits = (product?.purchase_units || []).some((unit) => unit.variant_id == null)
  if (persistedVariants.length === 0 && hasParentUnits) {
    return convert(product.id, variantDraft)
  }

  return create(product.id, variantDraft)
}

export function mergeUpdatedProductDetails(product, updatedFields) {
    return {
      ...product,
      ...updatedFields,
      purchase_units: product.purchase_units || [],
      variants: product.variants || [],
    }
}

export function createProductVariantDraft(sortOrder = 0) {
  return {
    id: null,
    name_en: '',
    name_hi: '',
    is_available: true,
    is_archived: false,
    sort_order: sortOrder,
    purchase_units: [{ id: null, unit_name: 'kg', price: '', is_active: true, sort_order: 0 }],
  }
}

export function appendProductVariantDraft(variants, parentUnits = []) {
  const currentVariants = Array.isArray(variants) ? variants : []
  const draft = createProductVariantDraft(currentVariants.length)

  // Only the first variety can inherit existing parent-level units.
  if (currentVariants.length === 0 && Array.isArray(parentUnits) && parentUnits.length > 0) {
    draft.purchase_units = parentUnits.map((unit, index) => ({
      ...unit,
      price: String(unit.price ?? ''),
      sort_order: unit.sort_order ?? index,
    }))
  }

  return [...currentVariants, draft]
}

export function updateProductVariantDraft(variants, index, changes) {
  return variants.map((variant, variantIndex) => (
    variantIndex === index ? { ...variant, ...changes } : variant
  ))
}

export function removeProductVariantDraft(variants, index) {
  return variants
    .filter((_, variantIndex) => variantIndex !== index)
    .map((variant, sortOrder) => ({ ...variant, sort_order: sortOrder }))
}

export function moveProductVariantDraft(variants, index, direction) {
  const targetIndex = index + direction
  if (index < 0 || targetIndex < 0 || index >= variants.length || targetIndex >= variants.length) return variants
  const reordered = [...variants]
  ;[reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]]
  return reordered.map((variant, sortOrder) => ({ ...variant, sort_order: sortOrder }))
}

export function validateProductVariantDrafts(variants) {
  if (!Array.isArray(variants)) return { error: 'Varieties must be a list.' }

  const englishNames = new Set()
  const hindiNames = new Set()
  const normalized = []

  for (const [index, variant] of variants.entries()) {
    const nameEn = String(variant?.name_en || '').trim()
    const nameHi = String(variant?.name_hi || '').trim()
    const englishKey = nameEn.toLocaleLowerCase()
    const hindiKey = nameHi.toLocaleLowerCase()
    if (!nameEn || !nameHi || nameEn.length > 100 || nameHi.length > 100) {
      return { error: 'missingNames' }
    }
    if (englishNames.has(englishKey) || hindiNames.has(hindiKey)) {
      return { error: 'duplicateVarieties' }
    }

    if (!Array.isArray(variant.purchase_units) || variant.purchase_units.length === 0) {
      return { error: 'missingUnits', varietyName: nameEn }
    }

    const unitNames = new Set()
    let hasActiveUnit = false
    const purchaseUnits = []
    for (const [unitIndex, unit] of variant.purchase_units.entries()) {
      const unitName = String(unit?.unit_name || '').trim()
      const unitKey = unitName.toLocaleLowerCase()
      const priceText = String(unit?.price ?? '').trim()
      const price = priceText ? Number(priceText) : Number.NaN
      if (!unitName || unitName.length > 40) return { error: 'invalidUnitName', varietyName: nameEn }
      if (unitNames.has(unitKey)) return { error: 'duplicateUnits', varietyName: nameEn }
      if (!Number.isFinite(price) || price <= 0 || price > 10000000 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-8) {
        return { error: 'invalidPrice', varietyName: nameEn }
      }

      unitNames.add(unitKey)
      hasActiveUnit ||= Boolean(unit.is_active)
      purchaseUnits.push({
        ...unit,
        unit_name: unitName,
        price,
        is_active: Boolean(unit.is_active),
        sort_order: unitIndex,
      })
    }
    if (!hasActiveUnit) return { error: 'noActiveUnit', varietyName: nameEn }

    englishNames.add(englishKey)
    hindiNames.add(hindiKey)
    normalized.push({
      ...variant,
      name_en: nameEn,
      name_hi: nameHi,
      is_available: Boolean(variant.is_available),
      is_archived: Boolean(variant.is_archived),
      sort_order: index,
      purchase_units: purchaseUnits,
    })
  }

  return { value: normalized }
}

export function attachPurchaseUnitsToVariants(products) {
  return (products ?? []).map((product) => ({
    ...product,
    variants: getProductVariants(product).map((variant) => ({
      ...variant,
      purchase_units: (product.purchase_units || [])
        .filter((unit) => unit.variant_id === variant.id)
        .sort((left, right) => (
          Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
          || String(left.unit_name || '').localeCompare(String(right.unit_name || ''))
        )),
    })),
    purchase_units: [...(product.purchase_units || [])].sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || String(left.unit_name || '').localeCompare(String(right.unit_name || ''))
    )),
  }))
}

export function getBuyerVisibleVariants(product) {
  if (!product || product.is_available !== true || product.is_archived === true) return []

  return getProductVariants(product).filter((variant) => (
    variant.is_available === true
    && variant.is_archived !== true
    && getBuyerPurchaseUnits(product, variant.id).length > 0
  ))
}

export function getBuyerPurchaseUnits(product, variantId = null) {
  if (!product || product.is_available !== true || product.is_archived === true) return []

  let units
  if (variantId != null) {
    const variant = getProductVariants(product).find((candidate) => candidate.id === variantId)
    if (!variant || variant.is_available !== true || variant.is_archived === true) return []

    units = Array.isArray(variant.purchase_units)
      ? variant.purchase_units
      : (product.purchase_units || []).filter((unit) => unit.variant_id === variantId)
  } else {
    units = (product.purchase_units || []).filter((unit) => unit.variant_id == null)
  }

  return units
    .filter((unit) => unit?.is_active === true)
    .slice()
    .sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || String(left.unit_name || '').localeCompare(String(right.unit_name || ''))
    ))
}

export function isBuyerProductVisible(product) {
  if (!product || product.is_available !== true || product.is_archived === true) return false

  if (getProductVariants(product).length > 0) {
    return getBuyerVisibleVariants(product).length > 0
  }

  return getBuyerPurchaseUnits(product).length > 0
}

export function makeCartLineKey(productId, variantId = null, purchaseUnitId = null) {
  if (!productId) return ''
  if (variantId) {
    return purchaseUnitId
      ? `${String(productId)}:${String(variantId)}:${String(purchaseUnitId)}`
      : `${String(productId)}:${String(variantId)}`
  }
  return String(productId)
}

export function parseCartLine(cartKey, cartItem = {}) {
  const [keyProductId, keyVariantId = null, keyUnitId = null] = String(cartKey).split(':')
  return {
    productId: cartItem.product_id || keyProductId,
    variantId: cartItem.variant_id ?? keyVariantId,
    purchaseUnitId: cartItem.purchase_unit_id ?? keyUnitId,
  }
}

export const demoVarietyProducts = [
  {
    id: 'demo-tomato',
    name_en: 'Tomato',
    name_hi: 'टमाटर',
    category: 'Vegetables',
    unit: 'kg',
    price: 0,
    is_available: true,
    is_archived: false,
    is_demo: true,
    purchase_units: [],
    variants: [
      {
        id: 'demo-tomato-hybrid',
        product_id: 'demo-tomato',
        name_en: 'Hybrid',
        name_hi: 'हाइब्रिड',
        is_available: true,
        is_archived: false,
        sort_order: 0,
        purchase_units: [
          { id: 'demo-hybrid-kg', product_id: 'demo-tomato', variant_id: 'demo-tomato-hybrid', unit_name: 'kg', price: 30, is_active: true, sort_order: 0 },
          { id: 'demo-hybrid-crate', product_id: 'demo-tomato', variant_id: 'demo-tomato-hybrid', unit_name: 'crate', price: 600, is_active: true, sort_order: 1 },
        ],
      },
      {
        id: 'demo-tomato-desi',
        product_id: 'demo-tomato',
        name_en: 'Desi',
        name_hi: 'देसी',
        is_available: true,
        is_archived: false,
        sort_order: 1,
        purchase_units: [
          { id: 'demo-desi-kg', product_id: 'demo-tomato', variant_id: 'demo-tomato-desi', unit_name: 'kg', price: 25, is_active: true, sort_order: 0 },
          { id: 'demo-desi-crate', product_id: 'demo-tomato', variant_id: 'demo-tomato-desi', unit_name: 'crate', price: 500, is_active: true, sort_order: 1 },
        ],
      },
      {
        id: 'demo-tomato-cherry',
        product_id: 'demo-tomato',
        name_en: 'Cherry',
        name_hi: 'चेरी',
        is_available: true,
        is_archived: false,
        sort_order: 2,
        purchase_units: [
          { id: 'demo-cherry-kg', product_id: 'demo-tomato', variant_id: 'demo-tomato-cherry', unit_name: 'kg', price: 80, is_active: true, sort_order: 0 },
          { id: 'demo-cherry-packet', product_id: 'demo-tomato', variant_id: 'demo-tomato-cherry', unit_name: 'packet', price: 100, is_active: true, sort_order: 1 },
        ],
      },
    ],
  },
  {
    id: 'demo-potato',
    name_en: 'Potato',
    name_hi: 'आलू',
    category: 'Vegetables',
    unit: 'kg',
    price: 0,
    is_available: true,
    is_archived: false,
    is_demo: true,
    variants: [],
    purchase_units: [
      { id: 'demo-potato-kg', product_id: 'demo-potato', variant_id: null, unit_name: 'kg', price: 20, is_active: true, sort_order: 0 },
      { id: 'demo-potato-katta', product_id: 'demo-potato', variant_id: null, unit_name: 'katta', price: 900, is_active: true, sort_order: 1 },
    ],
  },
]
