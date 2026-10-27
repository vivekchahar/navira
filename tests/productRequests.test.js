import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allowedProductRequestStatuses,
  createAdminProductRequestUpdate,
  prepareProductRequestRetry,
  validateProductRequest,
} from '../src/services/productRequestValidation.js'
import { translations } from '../src/i18n/translations.js'

test('product request names are trimmed and constrained', () => {
  assert.deepEqual(
    validateProductRequest({ productName: '  Dragon fruit  ', quantityKg: '1' }),
    {
      value: {
        productName: 'Dragon fruit',
        quantityKg: 1,
        requirements: null,
      },
    },
  )
  assert.equal(
    validateProductRequest({ productName: 'x', quantityKg: '1' }).error,
    'productRequestNameInvalid',
  )
})

test('product request quantities must be finite positive kg values with up to three decimals', () => {
  for (const quantityKg of ['0', '-1', '1.0001', '1.2345', '1e2', 'Infinity', '100000.001', '']) {
    assert.equal(
      validateProductRequest({ productName: 'Mango', quantityKg }).error,
      'productRequestQuantityInvalid',
      `Expected ${quantityKg} to be rejected`,
    )
  }

  assert.equal(
    validateProductRequest({ productName: 'Mango', quantityKg: '1.234' }).value.quantityKg,
    1.234,
  )
  assert.equal(
    validateProductRequest({ productName: 'Mango', quantityKg: '.125' }).value.quantityKg,
    0.125,
  )
})

test('request requirements are optional but bounded', () => {
  assert.equal(
    validateProductRequest({ productName: 'Mango', quantityKg: '2', requirements: '  ' }).value.requirements,
    null,
  )
  assert.equal(
    validateProductRequest({
      productName: 'Mango',
      quantityKg: '2',
      requirements: 'x'.repeat(1001),
    }).error,
    'productRequestRequirementsTooLong',
  )
})

test('admin status options mirror the permitted forward transitions', () => {
  assert.deepEqual(allowedProductRequestStatuses('pending'), ['pending', 'reviewing', 'unable_to_source'])
  assert.deepEqual(allowedProductRequestStatuses('reviewing'), ['reviewing', 'sourcing', 'available', 'unable_to_source'])
  assert.deepEqual(allowedProductRequestStatuses('available'), ['available'])
  assert.deepEqual(allowedProductRequestStatuses('invalid'), [])
})

test('request screens have English and Hindi labels and status translations', () => {
  const requiredKeys = [
    'routeRequestProduct',
    'routeMyProductRequests',
    'productRequestTitle',
    'productRequestName',
    'productRequestQuantity',
    'productRequestQuantityHelp',
    'productRequestSpecifications',
    'productRequestRetryKeyError',
    'productRequestStatusPending',
    'productRequestStatusReviewing',
    'productRequestStatusSourcing',
    'productRequestStatusAvailable',
    'productRequestStatusUnableToSource',
    'adminProductRequestsTitle',
    'adminProductRequestInternalNote',
  ]

  for (const language of ['en', 'hi']) {
    for (const key of requiredKeys) {
      assert.ok(translations[language][key], `Missing ${language} translation for ${key}`)
    }
  }
})

test('product request retries reuse the key for the same authenticated buyer and payload', () => {
  const records = new Map()
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
  }
  let keysCreated = 0
  const prepare = (value) => prepareProductRequestRetry({
    userId: 'buyer-1',
    value,
    storage,
    createIdempotencyKey: () => {
      keysCreated += 1
      return '123e4567-e89b-42d3-a456-426614174000'
    },
  })
  const payload = { productName: 'Mango', quantityKg: 1.234, requirements: null }

  const first = prepare(payload)
  const retry = prepare(payload)
  assert.equal(first.idempotencyKey, retry.idempotencyKey)
  assert.equal(keysCreated, 1)
  assert.equal(first.userId, 'buyer-1')
})

test('a changed payload gets a fresh key and retries fail closed when storage fails', () => {
  const records = new Map()
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
  }
  const keys = [
    '123e4567-e89b-42d3-a456-426614174000',
    '123e4567-e89b-42d3-a456-426614174001',
  ]
  const prepare = (value) => prepareProductRequestRetry({
    userId: 'buyer-1',
    value,
    storage,
    createIdempotencyKey: () => keys.shift(),
  })

  const first = prepare({ productName: 'Mango', quantityKg: 1, requirements: null })
  const changed = prepare({ productName: 'Mango', quantityKg: 2, requirements: null })
  assert.notEqual(first.idempotencyKey, changed.idempotencyKey)

  assert.throws(
    () => prepareProductRequestRetry({
      userId: 'buyer-1',
      value: { productName: 'Mango', quantityKg: 2, requirements: null },
      storage: { getItem: () => null, setItem: () => { throw new Error('storage full') } },
      createIdempotencyKey: () => '123e4567-e89b-42d3-a456-426614174002',
    }),
    (error) => error.code === 'productRequestRetryStorageUnavailable',
  )
  assert.throws(
    () => prepareProductRequestRetry({
      userId: 'buyer-1',
      value: { productName: 'Mango', quantityKg: 2, requirements: null },
      storage: { getItem: () => { throw new Error('storage blocked') }, setItem: () => {} },
      createIdempotencyKey: () => '123e4567-e89b-42d3-a456-426614174003',
    }),
    (error) => error.code === 'productRequestRetryStorageUnreadable',
  )
  assert.throws(
    () => prepareProductRequestRetry({
      userId: 'buyer-1',
      value: { productName: 'Mango', quantityKg: 2, requirements: null },
      storage: {
        getItem: () => JSON.stringify({
          userId: 'buyer-1',
          productName: 'Mango',
          quantityKg: '1',
          requirements: '',
          idempotencyKey: '123e4567-e89b-42d3-a456-426614174004',
          retryFingerprint: JSON.stringify({ productName: 'Mango', quantityKg: 2, requirements: null }),
        }),
        setItem: () => {},
      },
      createIdempotencyKey: () => '123e4567-e89b-42d3-a456-426614174005',
    }),
    (error) => error.code === 'productRequestRetryDataInvalid',
  )
})

test('status-only admin updates omit unchanged messages and notes', () => {
  const update = createAdminProductRequestUpdate({
    request: {
      id: 'request-1',
      buyer_message: 'Sourcing is underway',
      admin_note: 'Call supplier on Monday',
    },
    status: 'reviewing',
    buyerMessage: 'Sourcing is underway',
    adminNote: 'Call supplier on Monday',
  })

  assert.deepEqual(update, {
    requestId: 'request-1',
    status: 'reviewing',
    buyerMessage: null,
    adminNote: null,
  })
})
