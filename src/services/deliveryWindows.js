export const MAX_DELIVERY_INSTRUCTION_LENGTH = 160

const fixedDeliveryWindows = new Set(['early_morning', 'morning', 'later'])

export function normalizeDeliveryInstruction(value) {
  if (typeof value !== 'string') return ''
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0)
    return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159) ? ' ' : character
  }).join('').replace(/\s+/g, ' ').trim()
}

export function encodeDeliveryWindowForRpc(deliveryWindow, deliveryInstruction = '') {
  if (fixedDeliveryWindows.has(deliveryWindow)) return deliveryWindow
  if (deliveryWindow !== 'custom') return null

  const instruction = normalizeDeliveryInstruction(deliveryInstruction)
  if (!instruction || instruction.length > MAX_DELIVERY_INSTRUCTION_LENGTH) return null

  return `custom:${instruction}`
}

export function formatDeliveryWindow(order, t) {
  const deliveryWindow = order?.delivery_window

  if (deliveryWindow === 'custom') {
    const instruction = normalizeDeliveryInstruction(order.delivery_instruction)
    return instruction ? `${t.customTiming}: ${instruction}` : t.customTiming
  }
  if (deliveryWindow === 'early_morning') return t.earlyMorningWindow
  if (deliveryWindow === 'later') return t.laterWindow
  if (deliveryWindow === 'morning' || !deliveryWindow) return t.morningWindow

  return String(deliveryWindow)
}
