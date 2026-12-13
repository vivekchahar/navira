export function normalizeIndianPhone(value) {
  const compact = String(value ?? '').replace(/[\s()-]/g, '')
  let localNumber = null

  if (/^\+91\d{10}$/.test(compact)) {
    localNumber = compact.slice(3)
  } else if (/^91\d{10}$/.test(compact)) {
    localNumber = compact.slice(2)
  } else if (/^\d{10}$/.test(compact)) {
    localNumber = compact
  }

  return localNumber && /^[6-9]\d{9}$/.test(localNumber) ? `+91${localNumber}` : null
}
