import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  createBuyerAddressPayload,
  formatCoordinates,
  hasGpsPin,
  isValidCoordinatePair,
} from '../src/services/addressCoordinates.js'
import { translations } from '../src/i18n/translations.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const pickerSource = await readFile(new URL('../src/components/LocationPicker.jsx', import.meta.url), 'utf8')
const migration = await readFile(
  new URL('../supabase/migrations/20261213000000_add_delivery_coordinates.sql', import.meta.url),
  'utf8',
)

test('coordinate pairs validate inclusive geographic bounds and require both values', () => {
  assert.equal(isValidCoordinatePair(-90, -180), true)
  assert.equal(isValidCoordinatePair(90, 180), true)
  assert.equal(isValidCoordinatePair(0, 0), true)
  assert.equal(isValidCoordinatePair(null, null), true)
  assert.equal(isValidCoordinatePair(90.01, 0), false)
  assert.equal(isValidCoordinatePair(0, -180.01), false)
  assert.equal(isValidCoordinatePair(27, null), false)
  assert.equal(isValidCoordinatePair(Number.NaN, 0), false)
})

test('coordinate formatting keeps a stable four-decimal display and omits unpinned addresses', () => {
  assert.equal(formatCoordinates(27.215234, 77.942645), '27.2152, 77.9426')
  assert.equal(formatCoordinates(null, null), '')
  assert.equal(formatCoordinates(91, 0), '')
  assert.equal(hasGpsPin({ latitude: 0, longitude: 0 }), true)
  assert.equal(hasGpsPin({ latitude: null, longitude: null }), false)
})

test('address payload mapping includes GPS coordinates when pinned and nulls when not pinned', () => {
  const form = {
    label: '  Kitchen  ',
    recipient_name: ' Buyer ',
    phone: ' 9876543210 ',
    address_line_1: '  12 Market Road ',
    address_line_2: ' ',
    area: ' Sikandra ',
    city: ' Agra ',
    state: ' Uttar Pradesh ',
    pin_code: ' 282007 ',
    latitude: 27.2152,
    longitude: 77.9426,
  }
  const pinnedPayload = createBuyerAddressPayload(form)
  assert.deepEqual(
    [pinnedPayload.address_line1, pinnedPayload.address_line2, pinnedPayload.latitude, pinnedPayload.longitude],
    ['12 Market Road', null, 27.2152, 77.9426],
  )

  const manualPayload = createBuyerAddressPayload({ ...form, latitude: null, longitude: null })
  assert.equal(manualPayload.latitude, null)
  assert.equal(manualPayload.longitude, null)
  assert.throws(
    () => createBuyerAddressPayload({ ...form, latitude: 91 }),
    /Invalid address coordinates/,
  )
})

test('location picker uses browser GPS and interactive OpenStreetMap pin controls', () => {
  assert.match(pickerSource, /navigator\.geolocation\.getCurrentPosition/)
  assert.match(pickerSource, /enableHighAccuracy: true, timeout: 10000, maximumAge: 0/)
  assert.match(pickerSource, /tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/)
  assert.match(pickerSource, /draggable: true/)
  assert.match(pickerSource, /map\.on\('click'/)
  assert.match(pickerSource, /attribution: `<a href="https:\/\/www\.openstreetmap\.org\/copyright">\$\{t\.mapAttribution\}<\/a>`/)
  assert.match(appSource, /latitude, longitude/)
  assert.match(appSource, /createBuyerAddressPayload\(form\)/)
  assert.match(appSource, /t\.addGpsPrompt/)
})

test('location picker and checkout strings are translated in English and Hindi', () => {
  const keys = [
    'useCurrentLocation',
    'locationLoading',
    'locationPermissionDenied',
    'locationUnavailable',
    'locationTimeout',
    'locationUnsupported',
    'locationCoordinatesInvalid',
    'locationPickerHelp',
    'locationMapLabel',
    'mapAttribution',
    'clearPin',
    'gpsPinned',
    'addGpsPrompt',
  ]

  for (const language of ['en', 'hi']) {
    for (const key of keys) {
      assert.equal(typeof translations[language][key], 'string', `Missing ${language} translation for ${key}`)
      assert.ok(translations[language][key], `Empty ${language} translation for ${key}`)
    }
  }
})

test('migration constrains coordinate ranges and snapshots the address pin on orders', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS latitude double precision/)
  assert.match(migration, /ADD COLUMN IF NOT EXISTS longitude double precision/)
  assert.match(migration, /latitude IS NULL OR latitude BETWEEN -90 AND 90/)
  assert.match(migration, /longitude IS NULL OR longitude BETWEEN -180 AND 180/)
  assert.match(migration, /v_address\.pincode, v_address\.latitude, v_address\.longitude, p_idempotency_key/)
  assert.match(migration, /new\.latitude IS DISTINCT FROM old\.latitude OR new\.longitude IS DISTINCT FROM old\.longitude/)
})
