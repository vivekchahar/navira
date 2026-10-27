export function createAdminOrderDetailsLoader(rpc) {
  return async function getAdminOrderDetails(orderId) {
    if (typeof orderId !== 'string' || !orderId.trim()) {
      throw new Error('An order ID is required to load admin order details.')
    }

    const { data, error } = await rpc('admin_get_order_details', {
      p_order_id: orderId,
    })

    if (error) {
      throw new Error(`Admin order details could not be loaded: ${error.message}`)
    }

    if (!Array.isArray(data) || data.length > 1) {
      throw new Error('The admin order details service returned an invalid response.')
    }

    const details = data[0] ?? null
    if (details && details.id !== orderId) {
      throw new Error('The admin order details service returned a different order.')
    }

    return details
  }
}
