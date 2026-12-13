import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validateCreatedOrderMatchesCheckout } from '../src/services/orderCreationValidation.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const ordersService = await readFile(new URL('../src/services/orders.js', import.meta.url), 'utf8')
const orderMigration = await readFile(
  new URL('../supabase/migrations/20261029000100_product_purchase_units.sql', import.meta.url),
  'utf8',
)
const checkout = appSource.slice(
  appSource.indexOf('function Checkout('),
  appSource.indexOf('\nfunction createEmptyAddress'),
)
const createOrderFunction = orderMigration.match(
  /CREATE OR REPLACE FUNCTION public\.create_order\([\s\S]*?\$function\$([\s\S]*?)\$function\$;/i,
)?.[1]

test('checkout derives buyer identity from the verified session and selects a buyer-owned address', () => {
  assert.match(checkout, /const user = await getVerifiedUser\(\)/)
  assert.match(checkout, /\.eq\('user_id', user\.id\)/)
  assert.match(checkout, /createCheckoutSignature\(\{[\s\S]*buyerId: session\?\.user\?\.id/)
  assert.match(checkout, /purchase_unit_id: cartItem\.purchase_unit_id/)
  assert.doesNotMatch(checkout.match(/createOrder\(\{([\s\S]*?)\}\)/)?.[1] || '', /buyerId|buyer_id|user_id/)
})

test('order service sends only order inputs and the persisted idempotency key', () => {
  const rpcArguments = ordersService.match(/supabase\.rpc\('create_order', \{([\s\S]*?)\}\)/)?.[1] || ''
  assert.match(rpcArguments, /p_items: items/)
  assert.match(rpcArguments, /p_delivery_address_id: deliveryAddressId/)
  assert.match(rpcArguments, /p_delivery_window: rpcDeliveryWindow/)
  assert.match(ordersService, /encodeDeliveryWindowForRpc\(deliveryWindow, deliveryInstruction\)/)
  assert.match(rpcArguments, /p_payment_method: paymentMethod/)
  assert.match(rpcArguments, /p_idempotency_key: idempotencyKey/)
  assert.doesNotMatch(rpcArguments, /buyer_id|user_id|price|subtotal|delivery_charge|handling_charge|total/)
})

test('create_order authenticates, checks ownership, validates products and calculates charges from database state', () => {
  assert.ok(createOrderFunction, 'Expected the checked-in create_order function definition')
  assert.match(createOrderFunction, /v_buyer_id uuid := auth\.uid\(\)/)
  assert.match(createOrderFunction, /IF v_buyer_id IS NULL THEN/)
  assert.match(createOrderFunction, /WHERE id = p_delivery_address_id\s+AND user_id = v_buyer_id\s+FOR SHARE/)
  assert.match(createOrderFunction, /requested\.quantity <= 0[\s\S]*requested\.quantity > 10000[\s\S]*requested\.quantity <> round\(requested\.quantity, 3\)/)
  assert.match(createOrderFunction, /products\.is_available = true[\s\S]*products\.is_archived = false[\s\S]*units\.is_active = true/)
  assert.match(createOrderFunction, /JOIN public\.product_purchase_units AS units[\s\S]*FOR UPDATE OF products, units/)
  assert.match(createOrderFunction, /requested\.quantity \* units\.price/)
  assert.match(createOrderFunction, /FROM public\.order_settings[\s\S]*WHERE id = true\s+FOR SHARE/)
  assert.match(createOrderFunction, /v_settings\.delivery_charge/)
  assert.match(createOrderFunction, /v_settings\.handling_charge/)
  assert.match(createOrderFunction, /v_address\.address_line1/)
  assert.match(createOrderFunction, /v_address\.address_line2/)
  assert.match(createOrderFunction, /INSERT INTO public\.orders[\s\S]*INSERT INTO public\.order_items/)
  assert.match(createOrderFunction, /WHEN unique_violation THEN[\s\S]*WHERE buyer_id = v_buyer_id\s+AND idempotency_key = p_idempotency_key/)
})

test('checkout blocks repeated submission and offers a retry for address loading failures', () => {
  assert.match(checkout, /const submittingRef = useRef\(false\)/)
  assert.match(checkout, /runWithCheckoutSubmissionLock\(submittingRef, async \(\) =>/)
  assert.match(checkout, /setAddressLoadError\(/)
  assert.match(checkout, /onClick=\{retryAddressLoad\}/)
  assert.match(checkout, /role="alert">\{addressLoadError\}/)
  assert.match(checkout, /role="status">\{t\.loadingAddresses\}/)
  assert.match(checkout, /catch \(submitError\)[\s\S]*setError\(/)
})

test('created order verification rejects an old idempotent result with a different payload', () => {
  const order = {
    id: 'order-1',
    idempotency_key: 'same-key',
    delivery_address_id: 'address-1',
    delivery_window: 'morning',
    payment_method: 'cod',
  }
  const checkout = {
    items: [{ product_id: 'product-new', purchase_unit_id: 'unit-new', quantity: 3 }],
    deliveryAddressId: 'address-1',
    deliveryWindow: 'morning',
    paymentMethod: 'cod',
    idempotencyKey: 'same-key',
  }

  assert.throws(
    () => validateCreatedOrderMatchesCheckout(order, checkout, [
      { product_id: 'product-old', purchase_unit_id: 'unit-old', quantity: 2 },
    ]),
    /does not match this checkout attempt/,
  )
  assert.equal(
    validateCreatedOrderMatchesCheckout(order, checkout, [
      { product_id: 'product-new', purchase_unit_id: 'unit-new', quantity: 3 },
    ]),
    order,
  )
  assert.throws(
    () => validateCreatedOrderMatchesCheckout(order, checkout, [
      { product_id: 'product-new', purchase_unit_id: 'different-unit', quantity: 3 },
    ]),
    /does not match this checkout attempt/,
  )
  assert.throws(
    () => validateCreatedOrderMatchesCheckout({
      ...order,
      delivery_address_id: 'old-address',
    }, checkout, [{ product_id: 'product-new', purchase_unit_id: 'unit-new', quantity: 3 }]),
    /does not match this checkout attempt/,
  )
})

test('order service verifies the returned order and persisted item payload before returning it', () => {
  assert.match(ordersService, /\.from\('order_items'\)[\s\S]*\.select\('product_id, purchase_unit_id, quantity'\)[\s\S]*\.eq\('order_id', order\.id\)/)
  assert.match(ordersService, /validateCreatedOrderMatchesCheckout\(order,[\s\S]*persistedItems\)/)
})
