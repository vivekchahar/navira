import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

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
  assert.match(pages, /reportValidity\(\)/)
  assert.match(pages, /contactRequired/)
  assert.match(pages, /categoryRequired/)
  assert.match(pages, /notSent/)
  assert.match(pages, /This application was not submitted or saved/)
  assert.match(pages, /Your message was not sent or stored/)
  assert.doesNotMatch(pages, /(?:import\s+.*?from\s+|require\()\s*['"][^'"]*supabase/i)
  assert.doesNotMatch(pages, /fetch\s*\(/i)
  assert.match(pages, /Farmer or farmer group/)
  assert.match(pages, /Mandi trader/)
  assert.match(pages, /Wholesaler/)
  assert.match(pages, /type="email"/)
  assert.match(pages, /type="tel"/)
  assert.match(pages, /normalizeIndianPhone\(values\.phone\)/)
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
  assert.match(pages, /refund timeline/)
  assert.match(styles, /@media \(max-width: 720px\)/)
  assert.match(styles, /@media \(max-width: 520px\)/)
})
