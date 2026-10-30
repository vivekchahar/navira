import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { saveProductUnitsAndAvailability } from '../src/services/adminProductSave.js'

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')

test('admin product save calls availability only after units are saved', async () => {
  const calls = []
  const savedUnits = [{ id: 'unit-1', unit_name: 'crate', price: 600, is_active: true }]
  const savedProduct = { id: 'product-1', is_available: false }
  const result = await saveProductUnitsAndAvailability({
    productId: 'product-1',
    units: savedUnits,
    isAvailable: false,
    saveUnits: async (...args) => {
      calls.push(['units', ...args])
      return savedUnits
    },
    saveAvailability: async (...args) => {
      calls.push(['availability', ...args])
      return savedProduct
    },
  })

  assert.deepEqual(calls, [
    ['units', 'product-1', savedUnits],
    ['availability', 'product-1', false],
  ])
  assert.deepEqual(result, { savedUnits, savedProduct, availabilityError: null })
})

test('admin product save preserves successful units and returns availability failure for recovery', async () => {
  const calls = []
  const savedUnits = [{ id: 'unit-1', unit_name: 'crate', price: 600, is_active: true }]
  const availabilityError = new Error('RPC unavailable')
  const result = await saveProductUnitsAndAvailability({
    productId: 'product-1',
    units: savedUnits,
    isAvailable: true,
    saveUnits: async () => {
      calls.push('units')
      return savedUnits
    },
    saveAvailability: async () => {
      calls.push('availability')
      throw availabilityError
    },
  })

  assert.deepEqual(calls, ['units', 'availability'])
  assert.deepEqual(result, { savedUnits, savedProduct: null, availabilityError })
  assert.match(app, /setPendingAvailability\(\(current\) => \(\{ \.\.\.current, \[product\.id\]: draft\.isAvailable \}\)\)/)
  assert.match(app, /pendingAvailability=\{pendingAvailability\}/)
  assert.match(app, /retryAvailabilitySave=\{retryAvailabilitySave\}/)
  assert.match(app, /onClick=\{\(\) => retryAvailabilitySave\(product\)\}/)
  assert.doesNotMatch(app, /setPendingAvailability\(\{\}\)/)
  assert.match(app, /productFeedback\?\.type === 'error' \? productFeedback\.message : t\.adminPartialSave/)
  assert.match(app, /const savedProduct = await updateAdminProductAvailability\(product\.id, isAvailable\)/)
})

test('admin product save does not attempt availability when saving units fails', async () => {
  const availabilityError = new Error('Unit save failed')
  let availabilityCalled = false

  await assert.rejects(saveProductUnitsAndAvailability({
    productId: 'product-1',
    units: [],
    isAvailable: true,
    saveUnits: async () => { throw availabilityError },
    saveAvailability: async () => {
      availabilityCalled = true
    },
  }), availabilityError)

  assert.equal(availabilityCalled, false)
})
