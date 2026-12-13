import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { translations } from '../src/i18n/translations.js'
import {
  encodeDeliveryWindowForRpc,
  formatDeliveryWindow,
  MAX_DELIVERY_INSTRUCTION_LENGTH,
  normalizeDeliveryInstruction,
} from '../src/services/deliveryWindows.js'
import { validateCreatedOrderMatchesCheckout } from '../src/services/orderCreationValidation.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const deliveryMigration = await readFile(
  new URL('../supabase/migrations/20261203000000_delivery_windows_and_custom_instructions.sql', import.meta.url),
  'utf8',
)

test('fixed delivery windows keep their database values, including the early prep slot', () => {
  assert.equal(encodeDeliveryWindowForRpc('early_morning'), 'early_morning')
  assert.equal(encodeDeliveryWindowForRpc('morning'), 'morning')
  assert.equal(encodeDeliveryWindowForRpc('later'), 'later')
  assert.equal(encodeDeliveryWindowForRpc('unknown'), null)
})

test('custom delivery instructions are normalized and bounded before RPC submission', () => {
  assert.equal(
    encodeDeliveryWindowForRpc('custom', '  7:15 AM – shutter opens at 7 AM  '),
    'custom:7:15 AM – shutter opens at 7 AM',
  )
  assert.equal(normalizeDeliveryInstruction('  7:15\nAM  '), '7:15 AM')
  assert.equal(encodeDeliveryWindowForRpc('custom', '  '), null)
  assert.equal(encodeDeliveryWindowForRpc('custom', 'a'.repeat(MAX_DELIVERY_INSTRUCTION_LENGTH + 1)), null)
})

test('delivery display supports new, custom, and legacy orders', () => {
  const t = translations.en
  assert.equal(formatDeliveryWindow({ delivery_window: 'early_morning' }, t), t.earlyMorningWindow)
  assert.equal(formatDeliveryWindow({ delivery_window: 'morning' }, t), t.morningWindow)
  assert.equal(formatDeliveryWindow({ delivery_window: 'later' }, t), t.laterWindow)
  assert.equal(
    formatDeliveryWindow({ delivery_window: 'custom', delivery_instruction: '7:15 AM – shutter opens at 7 AM' }, t),
    `${t.customTiming}: 7:15 AM – shutter opens at 7 AM`,
  )
})

test('created-order validation checks custom instructions and accepts legacy rows without them', () => {
  const baseOrder = {
    id: 'order-1',
    idempotency_key: 'attempt-1',
    delivery_address_id: 'address-1',
    payment_method: 'cod',
  }
  const customOrder = {
    ...baseOrder,
    delivery_window: 'custom',
    delivery_instruction: '7:15 AM – shutter opens at 7 AM',
  }
  const customCheckout = {
    items: [],
    deliveryAddressId: 'address-1',
    deliveryWindow: 'custom',
    deliveryInstruction: '7:15 AM – shutter opens at 7 AM',
    paymentMethod: 'cod',
    idempotencyKey: 'attempt-1',
  }

  assert.equal(
    validateCreatedOrderMatchesCheckout(customOrder, customCheckout, []),
    customOrder,
  )
})

test('created-order validation rejects a different custom instruction and preserves legacy slot matching', () => {
  const baseOrder = {
    id: 'order-1',
    idempotency_key: 'attempt-1',
    delivery_address_id: 'address-1',
    payment_method: 'cod',
  }

  assert.throws(
    () => validateCreatedOrderMatchesCheckout({
      ...baseOrder,
      delivery_window: 'custom',
      delivery_instruction: '8:00 AM',
    }, {
      items: [],
      deliveryAddressId: 'address-1',
      deliveryWindow: 'custom',
      deliveryInstruction: '7:15 AM',
      paymentMethod: 'cod',
      idempotencyKey: 'attempt-1',
    }, []),
    /does not match this checkout attempt/,
  )

  const legacyOrder = { ...baseOrder, delivery_window: 'later' }
  assert.equal(
    validateCreatedOrderMatchesCheckout(legacyOrder, {
      items: [],
      deliveryAddressId: 'address-1',
      deliveryWindow: 'later',
      paymentMethod: 'cod',
      idempotencyKey: 'attempt-1',
    }, []),
    legacyOrder,
  )
})

test('new delivery-window copy exists in both languages and checkout exposes an accessible custom field', () => {
  for (const key of [
    'earlyMorningWindow',
    'customTiming',
    'customDeliveryInstructionLabel',
    'customDeliveryInstructionPlaceholder',
    'customDeliveryInstructionRequired',
    'deliveryWindowInvalid',
  ]) {
    assert.equal(typeof translations.en[key], 'string')
    assert.equal(typeof translations.hi[key], 'string')
    assert.ok(translations.en[key])
    assert.ok(translations.hi[key])
  }

  assert.match(appSource, /value="early_morning"/)
  assert.match(appSource, /value="custom"/)
  assert.match(appSource, /id="custom-delivery-instruction"/)
  assert.match(appSource, /aria-invalid=\{customDeliveryInstructionError\}/)
  assert.match(appSource, /aria-describedby=\{customDeliveryInstructionError \? 'custom-delivery-instruction-error' : undefined\}/)
  assert.match(appSource, /formatDeliveryWindow\(orderSubmitted, t\)/)
  assert.match(appSource, /formatDeliveryWindow\(order, t\)/)
})

test('create_order migration stores custom instructions separately and validates RPC input', () => {
  assert.match(deliveryMigration, /ADD COLUMN IF NOT EXISTS delivery_instruction text/i)
  assert.match(deliveryMigration, /p_delivery_window IN \('early_morning', 'morning', 'later'\)/)
  assert.match(deliveryMigration, /left\(p_delivery_window, 7\) = 'custom:'/)
  assert.match(deliveryMigration, /char_length\(v_delivery_instruction\) NOT BETWEEN 1 AND 160/)
  assert.match(deliveryMigration, /delivery_window,\s+delivery_instruction,/)
  assert.match(deliveryMigration, /v_delivery_window,\s+v_delivery_instruction,/)
})
