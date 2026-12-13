import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createCheckoutSignature,
  finalizeCheckoutSuccess,
  prepareCheckoutAttempt,
  runWithCheckoutSubmissionLock,
} from '../src/services/checkoutAttempt.js'

const storageKey = 'navira-checkout:buyer-1'
const checkoutSignature = JSON.stringify({ buyerId: 'buyer-1', items: [['product-1', 2]] })

test('checkout attempt restore failure blocks key replacement', () => {
  let keysCreated = 0
  assert.throws(
    () => prepareCheckoutAttempt({
      storage: {
        getItem: () => { throw new Error('storage blocked') },
        setItem: () => {},
      },
      storageKey,
      checkoutSignature,
      createIdempotencyKey: () => {
        keysCreated += 1
        return 'new-key'
      },
    }),
    (error) => error.code === 'checkoutAttemptStorageReadFailed',
  )
  assert.equal(keysCreated, 0)
})

test('checkout attempt persistence failure prevents returning a usable key', () => {
  assert.throws(
    () => prepareCheckoutAttempt({
      storage: {
        getItem: () => null,
        setItem: () => { throw new Error('storage full') },
      },
      storageKey,
      checkoutSignature,
      createIdempotencyKey: () => 'new-key',
    }),
    (error) => error.code === 'checkoutAttemptStorageWriteFailed',
  )
})

test('a successful order remains successful when stored-attempt cleanup fails', () => {
  const order = { id: 'order-1' }
  const result = finalizeCheckoutSuccess(
    order,
    { removeItem: () => { throw new Error('storage blocked') } },
    storageKey,
  )

  assert.equal(result.order, order)
  assert.match(result.cleanupError.message, /storage blocked/)
})

test('a matching persisted checkout attempt reuses its idempotency key', () => {
  const savedAttempt = { checkoutSignature, idempotencyKey: 'existing-key' }
  let keysCreated = 0
  const attempt = prepareCheckoutAttempt({
    storage: {
      getItem: () => JSON.stringify(savedAttempt),
      setItem: () => assert.fail('A matching attempt should not be rewritten'),
    },
    storageKey,
    checkoutSignature,
    createIdempotencyKey: () => {
      keysCreated += 1
      return 'new-key'
    },
  })

  assert.deepEqual(attempt, savedAttempt)
  assert.equal(keysCreated, 0)
})

test('cart, address, delivery, or payment changes produce a new attempt key', () => {
  const storage = new Map()
  let nextKey = 1
  const createAttempt = (changes = {}) => {
    const signature = createCheckoutSignature({
      buyerId: 'buyer-1',
      items: changes.items || { 'product-1': 2 },
      deliveryAddressId: changes.deliveryAddressId || 'address-1',
      deliveryWindow: changes.deliveryWindow || 'morning',
      deliveryInstruction: changes.deliveryInstruction || '',
      paymentMethod: changes.paymentMethod || 'cod',
    })
    return prepareCheckoutAttempt({
      storage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
      storageKey,
      checkoutSignature: signature,
      createIdempotencyKey: () => `key-${nextKey++}`,
    })
  }

  const first = createAttempt()
  const retry = createAttempt()

  assert.equal(retry.idempotencyKey, first.idempotencyKey)
  for (const changes of [
    { items: { 'product-1': 3 } },
    { deliveryAddressId: 'address-2' },
    { deliveryWindow: 'later' },
    { deliveryWindow: 'custom', deliveryInstruction: '7:15 AM – shutter opens at 7 AM' },
    { paymentMethod: 'upi' },
  ]) {
    const changedAttempt = createAttempt(changes)
    assert.notEqual(changedAttempt.checkoutSignature, first.checkoutSignature)
    assert.notEqual(changedAttempt.idempotencyKey, first.idempotencyKey)
  }
})

test('changing custom delivery instructions creates a distinct checkout attempt signature', () => {
  const firstSignature = createCheckoutSignature({
    buyerId: 'buyer-1',
    items: { 'product-1': 2 },
    deliveryAddressId: 'address-1',
    deliveryWindow: 'custom',
    deliveryInstruction: '7:15 AM',
    paymentMethod: 'cod',
  })
  const changedSignature = createCheckoutSignature({
    buyerId: 'buyer-1',
    items: { 'product-1': 2 },
    deliveryAddressId: 'address-1',
    deliveryWindow: 'custom',
    deliveryInstruction: '8:00 AM',
    paymentMethod: 'cod',
  })

  assert.notEqual(changedSignature, firstSignature)
})

test('checkout submission lock prevents concurrent duplicate requests', async () => {
  const lock = { current: false }
  let finishFirst
  let calls = 0
  const first = runWithCheckoutSubmissionLock(lock, async () => {
    calls += 1
    await new Promise((resolve) => { finishFirst = resolve })
  })
  const duplicate = await runWithCheckoutSubmissionLock(lock, async () => {
    calls += 1
  })

  assert.equal(duplicate, false)
  assert.equal(calls, 1)
  finishFirst()
  assert.equal(await first, true)
  assert.equal(lock.current, false)
})

test('failed submission releases the lock and keeps the same attempt key for retry', async () => {
  const lock = { current: false }
  const savedAttempt = { checkoutSignature, idempotencyKey: 'stable-key' }
  const retryAttempt = prepareCheckoutAttempt({
    storage: {
      getItem: () => JSON.stringify(savedAttempt),
      setItem: () => assert.fail('Retry must retain the persisted idempotency key'),
    },
    storageKey,
    checkoutSignature,
    createIdempotencyKey: () => 'unexpected-new-key',
  })

  await assert.rejects(
    runWithCheckoutSubmissionLock(lock, async () => {
      throw new Error('temporary RPC failure')
    }),
    /temporary RPC failure/,
  )
  assert.equal(lock.current, false)
  assert.equal(retryAttempt.idempotencyKey, savedAttempt.idempotencyKey)

  let retried = false
  assert.equal(await runWithCheckoutSubmissionLock(lock, async () => { retried = true }), true)
  assert.equal(retried, true)
})
