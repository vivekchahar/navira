import { supabase } from '../lib/supabaseClient'
import { createAdminOrderDetailsLoader } from './adminOrderDetailsService.js'
import { createAdminOrderStatusUpdater } from './adminOrderStatusService.js'

const updateOrderStatus = createAdminOrderStatusUpdater((...args) => supabase.rpc(...args))
const loadOrderDetails = createAdminOrderDetailsLoader((...args) => supabase.rpc(...args))

export async function getAdminOrders({ limit = 26, offset = 0, status = null } = {}) {
  const { data, error } = await supabase.rpc('admin_list_orders', {
    p_limit: limit,
    p_offset: offset,
    p_status: status,
  })

  if (error) {
    throw new Error(`Admin orders could not be loaded: ${error.message}`)
  }

  return data ?? []
}

export async function getAdminOrderItems(orderId) {
  if (!orderId) {
    throw new Error('An order ID is required to load admin order items.')
  }

  const { data, error } = await supabase.rpc('admin_get_order_items', {
    p_order_id: orderId,
  })

  if (error) {
    throw new Error(`Admin order items could not be loaded: ${error.message}`)
  }

  return data ?? []
}

export const getAdminOrderDetails = loadOrderDetails
export const updateAdminOrderStatus = updateOrderStatus
