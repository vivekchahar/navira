export const NAVIRA_CONTACTS = [
  {
    display: '+91 92592 94408',
    telephone: 'tel:+919259294408',
    whatsappNumber: '919259294408',
  },
  {
    display: '+91 99979 31225',
    telephone: 'tel:+919997931225',
    whatsappNumber: '919997931225',
  },
]

function printableValue(value) {
  return String(value ?? '').trim() || 'Not provided'
}

export function createContactEnquiryMessage(values) {
  return [
    'NAVIRA – NEW CONTACT ENQUIRY',
    '',
    `Name: ${printableValue(values.name)}`,
    `Phone: ${printableValue(values.phone)}`,
    `Email: ${printableValue(values.email)}`,
    `Topic: ${printableValue(values.topic)}`,
    `Message: ${printableValue(values.message)}`,
  ].join('\n')
}

export function createSupplierRegistrationMessage(values, categories) {
  return [
    'NAVIRA – NEW SUPPLIER REGISTRATION',
    '',
    `Supplier or business name: ${printableValue(values.supplierName)}`,
    `Contact person: ${printableValue(values.contact)}`,
    `Phone: ${printableValue(values.phone)}`,
    `Email: ${printableValue(values.email)}`,
    `Supplier type: ${printableValue(values.type)}`,
    `Location: ${printableValue(values.location)}`,
    `Products supplied: ${printableValue(categories.join(', '))}`,
    `Additional details: ${printableValue(values.description)}`,
  ].join('\n')
}

export function createWhatsAppUrl(contact, message) {
  return `https://wa.me/${contact.whatsappNumber}?text=${encodeURIComponent(message)}`
}