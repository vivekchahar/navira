import { normalizeDeliveryInstruction } from './deliveryWindows.js'

function createCheckoutAttemptError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

export function createCheckoutSignature({
  buyerId,
  items,
  deliveryAddressId,
  deliveryWindow,
  deliveryInstruction = '',
  paymentMethod,
}) {
  return JSON.stringify({
    buyerId: buyerId || '',
    items: Object.entries(items || {}).sort(([leftId], [rightId]) => leftId.localeCompare(rightId)),
    deliveryAddressId,
    deliveryWindow,
    deliveryInstruction: deliveryWindow === 'custom' ? normalizeDeliveryInstruction(deliveryInstruction) : '',
    paymentMethod,
  })
}

export async function runWithCheckoutSubmissionLock(lock, action) {
  if (lock.current) return false

  lock.current = true
  try {
    await action()
    return true
  } finally {
    lock.current = false
  }
}

export function prepareCheckoutAttempt({ storage, storageKey, checkoutSignature, createIdempotencyKey }) {
  let savedAttempt

  try {
    const serializedAttempt = storage.getItem(storageKey)
    if (serializedAttempt) {
      savedAttempt = JSON.parse(serializedAttempt)
      if (
        !savedAttempt
        || typeof savedAttempt.checkoutSignature !== 'string'
        || typeof savedAttempt.idempotencyKey !== 'string'
        || !savedAttempt.idempotencyKey
      ) {
        throw createCheckoutAttemptError('checkoutAttemptDataInvalid')
      }
    }
  } catch (error) {
    if (error?.code === 'checkoutAttemptDataInvalid') throw error
    throw createCheckoutAttemptError('checkoutAttemptStorageReadFailed')
  }

  if (savedAttempt?.checkoutSignature === checkoutSignature) {
    return savedAttempt
  }

  let idempotencyKey
  try {
    idempotencyKey = createIdempotencyKey()
  } catch {
    throw createCheckoutAttemptError('checkoutAttemptKeyUnavailable')
  }
  if (typeof idempotencyKey !== 'string' || !idempotencyKey) {
    throw createCheckoutAttemptError('checkoutAttemptKeyUnavailable')
  }

  const attempt = { checkoutSignature, idempotencyKey }
  try {
    storage.setItem(storageKey, JSON.stringify(attempt))
  } catch {
    throw createCheckoutAttemptError('checkoutAttemptStorageWriteFailed')
  }

  return attempt
}

export function clearCheckoutAttempt(storage, storageKey) {
  try {
    storage.removeItem(storageKey)
  } catch {
    throw createCheckoutAttemptError('checkoutAttemptStorageCleanupFailed')
  }
}

export function finalizeCheckoutSuccess(order, storage, storageKey) {
  try {
    storage.removeItem(storageKey)
    return { order, cleanupError: null }
  } catch (cleanupError) {
    return { order, cleanupError }
  }
}
