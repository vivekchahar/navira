import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  createContactEnquiryMessage,
  createSupplierRegistrationMessage,
  createWhatsAppUrl,
  NAVIRA_CONTACTS,
} from '../src/services/whatsappMessages.js'

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const pages = await readFile(new URL('../src/components/InformationPages.jsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/components/InformationPages.css', import.meta.url), 'utf8')
const appStyles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
const translations = await readFile(new URL('../src/i18n/translations.js', import.meta.url), 'utf8')

const footerRoutes = [
  ['/contact', 'contact', 'HelpContactPage'],
  ['/supplier-registration', 'supplier-registration', 'SupplierRegistrationPage'],
  ['/terms', 'terms', 'TermsPage'],
  ['/privacy', 'privacy', 'PrivacyPage'],
  ['/refund-policy', 'refund-policy', 'RefundPage'],
  ['/delivery-policy', 'delivery-policy', 'DeliveryPage'],
]

test('all six footer pages have route renderers and direct Vercel refresh rewrites', () => {
  const rewritePaths = vercel.rewrites.map(({ source, destination }) => {
    assert.equal(destination, '/index.html')
    return source
  })
  for (const [path, route, component] of footerRoutes) {
    assert.ok(rewritePaths.includes(path), `Missing Vercel rewrite for ${path}`)
    assert.ok(app.includes(`href="${path}"`), `Missing footer link for ${path}`)
    assert.ok(app.includes(`portalRoute === '${route}' && <${component}`), `Missing route renderer for ${route}`)
  }
  assert.match(app, /window\.location\.pathname/)
  assert.match(app, /window\.addEventListener\('popstate'/)
})

test('footer navigation preserves the existing buyer shell and bottom navigation spacing', () => {
  assert.match(app, /<Footer t=\{t\} navigate=\{navigate\} \/>/)
  assert.match(app, /<BuyerBottomNavigation route=\{portalRoute\}/)
  assert.match(appStyles, /\.site-frame\.has-bottom-navigation main \{ padding-bottom:/)
  assert.match(appStyles, /\.site-frame\.has-bottom-navigation \.site-footer \{ padding-bottom:/)
  assert.match(app, /navigate\(route\)\s*window\.scrollTo\(0, 0\)/)
  assert.match(translations, /footerNavigation: 'Footer navigation'/)
  assert.match(translations, /footerNavigation: 'पृष्ठ के लिंक'/)
})

test('contact and supplier forms validate inputs without claiming to submit or persist them', () => {
  const contactForm = pages.match(/export function HelpContactPage\([\s\S]*?export function SupplierRegistrationPage/)?.[0] || ''
  const supplierForm = pages.match(/export function SupplierRegistrationPage\([\s\S]*?function WhatsAppSubmissionLinks/)?.[0] || ''

  assert.match(contactForm, /reportValidity\(\)/)
  assert.match(contactForm, /contactRequired/)
  assert.match(contactForm, /normalizeIndianPhone\(values\.phone\)/)
  assert.match(contactForm, /<input name="name"[^>]*required/)
  assert.match(contactForm, /<select name="topic"[^>]*required/)
  assert.match(contactForm, /<textarea name="message"[^>]*required/)
  assert.match(contactForm, /onReset=\{reset\}/)
  assert.match(contactForm, /createContactEnquiryMessage\(values\)/)
  assert.match(contactForm, /setPreparedWhatsAppMessage\(''\)/)

  assert.match(supplierForm, /reportValidity\(\)/)
  assert.match(supplierForm, /categoryRequired/)
  assert.match(supplierForm, /normalizeIndianPhone\(values\.phone\)/)
  for (const field of ['supplier-name', 'contact-person', 'phone', 'location', 'description']) {
    assert.match(supplierForm, new RegExp(`<input name="${field}"[^>]*required|<textarea name="${field}"[^>]*required`))
  }
  assert.match(supplierForm, /<select name="supplier-type"[^>]*required/)
  assert.match(supplierForm, /<input type="checkbox" name="produce-category"[^>]*required|categoryRequired/)
  assert.match(supplierForm, /createSupplierRegistrationMessage\(values, categories\)/)
  assert.match(supplierForm, /onReset=\{reset\}/)
  assert.match(supplierForm, /setCategories\(\[\]\)/)

  assert.doesNotMatch(pages, /(?:import\s+.*?from\s+|require\()\s*['"][^'"]*supabase/i)
  assert.doesNotMatch(pages, /fetch\s*\(/i)
  assert.doesNotMatch(pages, /console\.(?:log|error|warn)\s*\(/i)
  assert.doesNotMatch(pages, /window\.open\s*\(/i)
  assert.match(pages, /target="_blank"[\s\S]*?rel="noopener noreferrer"/)
  assert.match(pages, /Farmer or farmer group/)
  assert.match(pages, /Mandi trader/)
  assert.match(pages, /Wholesaler/)
  assert.match(pages, /type="email"/)
  assert.match(pages, /type="tel"/)
  assert.match(pages, /This form does not send or store your message/)
  assert.match(pages, /यह फ़ॉर्म संदेश न भेजता है न सेव करता है/)
  assert.match(pages, /Opening a recipient link shares this prepared message with WhatsApp/)
  assert.match(pages, /प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है/)
})

test('contact page shows localized call and WhatsApp actions for both official numbers', () => {
  assert.deepEqual(NAVIRA_CONTACTS.map(({ display, telephone, whatsappNumber }) => ({ display, telephone, whatsappNumber })), [
    { display: '+91 92592 94408', telephone: 'tel:+919259294408', whatsappNumber: '919259294408' },
    { display: '+91 99979 31225', telephone: 'tel:+919997931225', whatsappNumber: '919997931225' },
  ])
  assert.match(pages, /href=\{contact\.telephone\}[^>]*aria-label=/)
  assert.match(pages, /href=\{createWhatsAppUrl\(contact, ''\)\}/)
  assert.match(pages, /contactTitle: 'Contact Navira'/)
  assert.match(pages, /contactTitle: 'Navira से संपर्क करें'/)
  assert.match(pages, /callUs: 'Call us'/)
  assert.match(pages, /callUs: 'हमें कॉल करें'/)
  assert.match(pages, /target="_blank" rel="noopener noreferrer"/)
  assert.match(pages, /text\.formTitle/)
  assert.match(pages, /text\.faqTitle/)
  assert.match(styles, /\.contact-options-grid[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(styles, /@media \(max-width: 720px\)[\s\S]*\.contact-options-grid[\s\S]*grid-template-columns: 1fr/)
})

test('contact enquiry includes every existing field and creates matching encoded recipient URLs', () => {
  const message = createContactEnquiryMessage({
    name: 'आशा & Sons',
    phone: '+91 98765 43210',
    email: 'asha+navira@example.in',
    topic: 'Delivery & quality',
    message: 'टमाटर चाहिए? 2 crates + urgent!',
  })
  const urls = NAVIRA_CONTACTS.map((contact) => createWhatsAppUrl(contact, message))

  assert.match(message, /^NAVIRA – NEW CONTACT ENQUIRY/)
  for (const field of ['Name: आशा & Sons', 'Phone: +91 98765 43210', 'Email: asha+navira@example.in', 'Topic: Delivery & quality', 'Message: टमाटर चाहिए? 2 crates + urgent!']) {
    assert.ok(message.includes(field), `Missing contact field: ${field}`)
  }
  assert.deepEqual(urls, NAVIRA_CONTACTS.map((contact) => (
    `https://wa.me/${contact.whatsappNumber}?text=${encodeURIComponent(message)}`
  )))
  assert.deepEqual(urls.map((url) => new URL(url).searchParams.get('text')), [message, message])
  assert.equal(createWhatsAppUrl(NAVIRA_CONTACTS[0], message).includes(encodeURIComponent('आशा & Sons')), true)
})

test('supplier registration includes every existing field, including optional email and all selected products', () => {
  const message = createSupplierRegistrationMessage({
    supplierName: 'Kisan & Co.',
    contact: 'रीना देवी',
    phone: '9999999999',
    email: 'sales@example.in',
    type: 'Farmer or farmer group',
    location: 'Agra, Uttar Pradesh',
    description: 'मौसमी सब्ज़ियाँ, सुबह की सप्लाई।',
  }, ['Vegetables', 'Fruit', 'हरी सब्ज़ियाँ'])

  assert.match(message, /^NAVIRA – NEW SUPPLIER REGISTRATION/)
  for (const field of [
    'Supplier or business name: Kisan & Co.',
    'Contact person: रीना देवी',
    'Phone: 9999999999',
    'Email: sales@example.in',
    'Supplier type: Farmer or farmer group',
    'Location: Agra, Uttar Pradesh',
    'Products supplied: Vegetables, Fruit, हरी सब्ज़ियाँ',
    'Additional details: मौसमी सब्ज़ियाँ, सुबह की सप्लाई।',
  ]) {
    assert.ok(message.includes(field), `Missing supplier field: ${field}`)
  }
  assert.deepEqual(
    NAVIRA_CONTACTS.map((contact) => new URL(createWhatsAppUrl(contact, message)).searchParams.get('text')),
    [message, message],
  )
})

test('policy pages are marked for review and describe app data without unsupported guarantees', () => {
  for (const title of ['Terms of Service', 'Privacy Policy', 'Refund Policy', 'Delivery Policy']) {
    assert.ok(pages.includes(title), `Missing policy title: ${title}`)
  }
  assert.match(pages, /Business review required/)
  assert.match(pages, /retention schedule/)
  assert.match(pages, /No third-party analytics integration was found/)
  assert.match(pages, /Google Fonts/)
  assert.match(pages, /persist buyer sessions in the browser/)
  assert.match(pages, /Opening a WhatsApp recipient link shares the prepared message with WhatsApp/)
  assert.match(pages, /WhatsApp प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है/)
  assert.match(pages, /refund timeline/)
  assert.match(styles, /@media \(max-width: 720px\)/)
  assert.match(styles, /@media \(max-width: 520px\)/)
})
