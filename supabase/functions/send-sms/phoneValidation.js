export function normalizeIndianE164Phone(phone) {
  if (typeof phone !== 'string') return null

  const compact = phone.replace(/[\s()-]/g, '')
  return /^\+91[6-9]\d{9}$/.test(compact) ? compact : null
}
