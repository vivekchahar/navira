export const PRODUCT_REQUEST_STATUSES = [
  'pending',
  'reviewing',
  'sourcing',
  'available',
  'unable_to_source',
]

export const PRODUCT_REQUEST_MAX_QUANTITY_KG = 100000

function createRetryError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

export function prepareProductRequestRetry({ userId, value, storage, createIdempotencyKey }) {
  if (!userId) {
    throw createRetryError('productRequestRetryUserRequired')
  }

  const fingerprint = JSON.stringify(value)
  const storageKey = `navira:pending-product-request:${userId}`
  let serialized

  try {
    serialized = storage.getItem(storageKey)
  } catch {
    throw createRetryError('productRequestRetryStorageUnreadable')
  }

  let saved
  if (serialized) {
    try {
      saved = JSON.parse(serialized)
    } catch {
      throw createRetryError('productRequestRetryDataInvalid')
    }
    if (
      !saved
      || saved.userId !== userId
      || typeof saved.productName !== 'string'
      || typeof saved.quantityKg !== 'string'
      || typeof saved.requirements !== 'string'
      || typeof saved.idempotencyKey !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.idempotencyKey)
      || typeof saved.retryFingerprint !== 'string'
    ) {
      throw createRetryError('productRequestRetryDataInvalid')
    }

    const savedValidation = validateProductRequest({
      productName: saved.productName,
      quantityKg: saved.quantityKg,
      requirements: saved.requirements,
    })
    if (
      savedValidation.error
      || JSON.stringify(savedValidation.value) !== saved.retryFingerprint
    ) {
      throw createRetryError('productRequestRetryDataInvalid')
    }
  }

  let idempotencyKey = saved?.retryFingerprint === fingerprint ? saved.idempotencyKey : ''
  if (!idempotencyKey) {
    try {
      idempotencyKey = createIdempotencyKey()
    } catch {
      throw createRetryError('productRequestRetryKeyUnavailable')
    }
  }

  const pending = {
    userId,
    ...value,
    quantityKg: String(value.quantityKg),
    requirements: value.requirements || '',
    idempotencyKey,
    retryFingerprint: fingerprint,
  }

  try {
    storage.setItem(storageKey, JSON.stringify(pending))
  } catch {
    throw createRetryError('productRequestRetryStorageUnavailable')
  }

  return pending
}

export function validateProductRequest({ productName, quantityKg, requirements }) {
  const normalizedName = String(productName ?? '').trim()
  const normalizedRequirements = String(requirements ?? '').trim()

  if (normalizedName.length < 2 || normalizedName.length > 120) {
    return { error: 'productRequestNameInvalid' }
  }

  if (normalizedRequirements.length > 1000) {
    return { error: 'productRequestRequirementsTooLong' }
  }

  const quantityText = String(quantityKg ?? '').trim()
  if (!/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(quantityText)) {
    return { error: 'productRequestQuantityInvalid' }
  }

  const normalizedQuantity = Number(quantityText)
  if (
    !Number.isFinite(normalizedQuantity)
    || normalizedQuantity <= 0
    || normalizedQuantity > PRODUCT_REQUEST_MAX_QUANTITY_KG
  ) {
    return { error: 'productRequestQuantityInvalid' }
  }

  return {
    value: {
      productName: normalizedName,
      quantityKg: normalizedQuantity,
      requirements: normalizedRequirements || null,
    },
  }
}

export function allowedProductRequestStatuses(currentStatus) {
  const transitions = {
    pending: ['reviewing', 'unable_to_source'],
    reviewing: ['sourcing', 'available', 'unable_to_source'],
    sourcing: ['available', 'unable_to_source'],
    available: [],
    unable_to_source: [],
  }

  return PRODUCT_REQUEST_STATUSES.filter(
    (status) => status === currentStatus || transitions[currentStatus]?.includes(status),
  )
}

export function createAdminProductRequestUpdate({ request, status, buyerMessage, adminNote }) {
  return {
    requestId: request.id,
    status,
    buyerMessage: buyerMessage === (request.buyer_message || '') ? null : buyerMessage,
    adminNote: adminNote === (request.admin_note || '') ? null : adminNote,
  }
}
