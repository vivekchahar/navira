import { supabase } from '../lib/supabaseClient'
import { validateCreatedOrderMatchesCheckout } from './orderCreationValidation.js'
import { findMostRecentOrderWithItems } from './repeatOrder.js'
import { encodeDeliveryWindowForRpc, normalizeDeliveryInstruction } from './deliveryWindows.js'

const orderSelect = '*'
const orderItemsSelect = '*'

export async function createOrder({ items, deliveryAddressId, deliveryWindow, deliveryInstruction = '', paymentMethod, idempotencyKey }) {
  const rpcDeliveryWindow = encodeDeliveryWindowForRpc(deliveryWindow, deliveryInstruction)
  if (!rpcDeliveryWindow) {
    const invalidWindowError = new Error('invalid_delivery_window')
    invalidWindowError.code = 'invalid_delivery_window'
    throw invalidWindowError
  }

  const { data, error } = await supabase.rpc('create_order', {
    p_items: items,
    p_delivery_address_id: deliveryAddressId,
    p_delivery_window: rpcDeliveryWindow,
    p_payment_method: paymentMethod,
    p_idempotency_key: idempotencyKey,
  })

  if (error) {
    if (/invalid delivery window|custom delivery instruction/i.test(error.message || '')) {
      const invalidWindowError = new Error('invalid_delivery_window')
      invalidWindowError.code = 'invalid_delivery_window'
      throw invalidWindowError
    }
    throw error
  }

  const order = Array.isArray(data) ? data[0] : data
  if (!order || !order.id) {
    throw new Error('The order service returned an invalid order response')
  }

  let { data: persistedItems, error: itemsError } = await supabase
    .from('order_items')
    .select('product_id, purchase_unit_id, quantity')
    .eq('order_id', order.id)

  if (isMissingPurchaseUnitColumn(itemsError)) {
    const legacyResult = await supabase
      .from('order_items')
      .select('product_id, quantity')
      .eq('order_id', order.id)
    persistedItems = legacyResult.data
    itemsError = legacyResult.error
  }
  if (!itemsError && Array.isArray(items) && items.some((item) => item.variant_id != null || item.variant_name != null)) {
    const { data: variantPersistedItems, error: variantItemsError } = await supabase
      .from('order_items')
      .select('product_id, purchase_unit_id, variant_id, quantity')
      .eq('order_id', order.id)
    if (!variantItemsError) {
      persistedItems = variantPersistedItems || persistedItems
    }
  }

  if (itemsError) {
    throw new Error(`The created order could not be verified: ${itemsError.message}`)
  }

  return validateCreatedOrderMatchesCheckout(order, {
    items,
    deliveryAddressId,
    deliveryWindow,
    deliveryInstruction: deliveryWindow === 'custom' ? normalizeDeliveryInstruction(deliveryInstruction) : '',
    paymentMethod,
    idempotencyKey,
  }, persistedItems)
}

export async function getBuyerOrders() {
  const { data, error } = await supabase
    .from('orders')
    .select(orderSelect)
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }

  const orders = data || []
  if (!orders.length) return orders

  let itemResult = await supabase
    .from('order_items')
    .select('id, order_id, product_id, purchase_unit_id, product_name, product_unit, quantity, variant_id, variant_name, unit_price, line_total')
    .in('order_id', orders.map((order) => order.id))

  if (isMissingOrderVariantColumn(itemResult.error)) {
    itemResult = await supabase
      .from('order_items')
      .select('id, order_id, product_id, purchase_unit_id, product_name, product_unit, quantity, unit_price, line_total')
      .in('order_id', orders.map((order) => order.id))
  }

  if (isMissingPurchaseUnitColumn(itemResult.error)) {
    itemResult = await supabase
      .from('order_items')
      .select('id, order_id, product_id, product_name, product_unit, quantity, variant_id, variant_name, unit_price, line_total')
      .in('order_id', orders.map((order) => order.id))
  }

  if (isMissingOrderVariantColumn(itemResult.error)) {
    itemResult = await supabase
      .from('order_items')
      .select('id, order_id, product_id, product_name, product_unit, quantity, unit_price, line_total')
      .in('order_id', orders.map((order) => order.id))
  }
  if (itemResult.error) throw itemResult.error

  const items = itemResult.data
  const itemsByOrder = new Map()
  for (const item of items || []) {
    const orderItems = itemsByOrder.get(item.order_id) || []
    orderItems.push(item)
    itemsByOrder.set(item.order_id, orderItems)
  }

  return orders.map((order) => ({ ...order, items: itemsByOrder.get(order.id) || [] }))
}

export async function getMostRecentBuyerOrderWithItems() {
  const orders = await getBuyerOrders()
  return findMostRecentOrderWithItems(orders)
}

export async function getBuyerOrder(orderId) {
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(orderSelect)
    .eq('id', orderId)
    .maybeSingle()

  if (orderError) {
    throw orderError
  }
  if (!order) {
    return null
  }

  const { data: items, error: itemsError } = await supabase
    .from('order_items')
    .select(orderItemsSelect)
    .eq('order_id', order.id)
    .order('created_at', { ascending: true })

  if (itemsError) {
    throw itemsError
  }

  return { order, items: items || [] }
}

function isMissingPurchaseUnitColumn(error) {
  const message = String(error?.message || '')
  return ['42703', 'PGRST204'].includes(error?.code)
    && /purchase_unit_id/i.test(message)
}
function isMissingOrderVariantColumn(error) {
  const message = String(error?.message || '')
  return ['42703', 'PGRST204'].includes(error?.code)
    && /(variant_id|variant_name)/i.test(message)
}
