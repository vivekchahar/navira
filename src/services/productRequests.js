import { supabase } from '../lib/supabaseClient'

export async function submitProductRequest({ productName, quantityKg, requirements, idempotencyKey }) {
  if (!idempotencyKey) {
    throw new Error('A retry-safe product request key is required.')
  }

  const { data, error } = await supabase.rpc('submit_product_request', {
    p_product_name: productName,
    p_quantity_kg: quantityKg,
    p_requirements: requirements,
    p_idempotency_key: idempotencyKey,
  })

  if (error) {
    throw new Error(`Product request could not be submitted: ${error.message}`)
  }

  const request = Array.isArray(data) ? data[0] : data
  if (!request?.id) {
    throw new Error('The product request service returned an invalid response.')
  }

  return request
}

export async function getMyProductRequests({ limit = 26, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc('list_my_product_requests', {
    p_limit: limit,
    p_offset: offset,
  })

  if (error) {
    throw new Error(`Your product requests could not be loaded: ${error.message}`)
  }

  return data ?? []
}

export async function getAdminProductRequests({ limit = 26, offset = 0, status = null } = {}) {
  const { data, error } = await supabase.rpc('admin_list_product_requests', {
    p_limit: limit,
    p_offset: offset,
    p_status: status,
  })

  if (error) {
    throw new Error(`Product requests could not be loaded: ${error.message}`)
  }

  return data ?? []
}

export async function updateAdminProductRequest({ requestId, status, buyerMessage, adminNote }) {
  const { data, error } = await supabase.rpc('admin_update_product_request', {
    p_request_id: requestId,
    p_status: status,
    p_buyer_message: buyerMessage,
    p_admin_note: adminNote,
  })

  if (error) {
    throw new Error(`Product request could not be updated: ${error.message}`)
  }

  const request = Array.isArray(data) ? data[0] : data
  if (!request?.id) {
    throw new Error('The product request update service returned an invalid response.')
  }

  return request
}
