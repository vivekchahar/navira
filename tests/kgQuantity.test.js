import assert from 'node:assert/strict'
import test from 'node:test'
import { isValidKgQuantity } from '../src/services/kgQuantity.js'

test('accepts positive kg quantities up to three decimal places', () => {
  for (const quantity of ['0.001', '1', '1.234', '10000', 0.001, 1, 1.234]) {
    assert.equal(isValidKgQuantity(quantity), true, `Expected ${quantity} to be accepted`)
  }
})

test('rejects zero, negative, non-finite, excessive, and over-precision quantities', () => {
  for (const quantity of ['0', '-1', '1.2345', '10000.001', 'NaN', 'Infinity', '1e2', '', 0, -1, NaN, Infinity]) {
    assert.equal(isValidKgQuantity(quantity), false, `Expected ${quantity} to be rejected`)
  }
})
