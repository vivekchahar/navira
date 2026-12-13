export function normalizeIndianE164Phone(phone) {
  if (typeof phone !== 'string') return null

  const compact = phone.replace(/[\s()-]/g, '')
  if (/^\+91[6-9]\d{9}$/.test(compact)) return compact
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`
  return null
}
