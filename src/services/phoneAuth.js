export function normalizeIndianPhone(value) {
  const compact = String(value ?? '').replace(/[\s()-]/g, '')
  let localNumber = compact

  if (compact.startsWith('+91')) {
    localNumber = compact.slice(3)
  } else if (compact.startsWith('91') && compact.length === 12) {
    localNumber = compact.slice(2)
  }

  return /^[6-9]\d{9}$/.test(localNumber) ? `+91${localNumber}` : null
}
