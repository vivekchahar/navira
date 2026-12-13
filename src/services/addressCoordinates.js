export function isValidCoordinatePair(latitude, longitude) {
  if (latitude === null && longitude === null) return true

  return Number.isFinite(latitude)
    && latitude >= -90
    && latitude <= 90
    && Number.isFinite(longitude)
    && longitude >= -180
    && longitude <= 180
}

export function hasGpsPin(address) {
  return isValidCoordinatePair(address?.latitude, address?.longitude)
    && address?.latitude !== null
    && address?.latitude !== undefined
}

export function formatCoordinates(latitude, longitude) {
  if (!isValidCoordinatePair(latitude, longitude) || latitude === null) return ''

  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
}

export function createBuyerAddressPayload(form) {
  const latitude = form.latitude ?? null
  const longitude = form.longitude ?? null

  if (!isValidCoordinatePair(latitude, longitude)) {
    const error = new TypeError('Invalid address coordinates')
    error.code = 'invalid_address_coordinates'
    throw error
  }

  return {
    label: form.label.trim(),
    recipient_name: form.recipient_name.trim(),
    phone: form.phone.trim(),
    address_line1: form.address_line_1.trim(),
    address_line2: form.address_line_2.trim() || null,
    area: form.area.trim(),
    city: form.city.trim(),
    state: form.state.trim(),
    pincode: form.pin_code.trim(),
    is_default: false,
    latitude,
    longitude,
  }
}
