import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { normalizeIndianPhone } from '../src/services/phoneAuth.js'
import { normalizeIndianE164Phone } from '../supabase/functions/send-sms/phoneValidation.js'
import { translations } from '../src/i18n/translations.js'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const smsFunction = await readFile(
  new URL('../supabase/functions/send-sms/index.ts', import.meta.url),
  'utf8',
)

test('normalizes valid Indian mobile numbers to E.164 and rejects invalid numbers', () => {
  assert.equal(normalizeIndianPhone('9876543210'), '+919876543210')
  assert.equal(normalizeIndianPhone('+91 98765-43210'), '+919876543210')
  assert.equal(normalizeIndianPhone('91 9876543210'), '+919876543210')
  assert.equal(normalizeIndianPhone('5876543210'), null)
  assert.equal(normalizeIndianPhone('987654321'), null)
  assert.equal(normalizeIndianPhone('98765432100'), null)
})

test('SMS hook canonicalizes formatting but accepts only valid Indian E.164 mobile numbers', () => {
  assert.equal(normalizeIndianE164Phone('+919876544993'), '+919876544993')
  assert.equal(normalizeIndianE164Phone('+91 98765-44993'), '+919876544993')
  assert.equal(normalizeIndianE164Phone('+91 (98765) 44993'), '+919876544993')
  assert.equal(normalizeIndianE164Phone('+915123456789'), null)
  assert.equal(normalizeIndianE164Phone('+14155552671'), null)
  assert.equal(normalizeIndianE164Phone('919876544993'), null)
  assert.equal(normalizeIndianE164Phone('9876544993'), null)
  assert.equal(normalizeIndianE164Phone('+91987654499'), null)
  assert.equal(normalizeIndianE164Phone(null), null)
})

test('AuthPage supports SMS OTP registration and login while retaining email-password auth', () => {
  const authPage = appSource.slice(
    appSource.indexOf('function AuthPage('),
    appSource.indexOf('\nfunction EmptyState('),
  )

  assert.match(authPage, /const authMethod = 'email'/)
  assert.doesNotMatch(authPage, /setAuthMethod|useEmailPassword|useMobileOtp/)
  assert.match(authPage, /authMethod === 'phone' \?/)
  assert.match(authPage, /const options = \{ shouldCreateUser: isRegistering \}/)
  assert.match(authPage, /signInWithOtp\(\{[\s\S]*phone: normalizedPhone,[\s\S]*options,/)
  assert.match(authPage, /verifyOtp\(\{[\s\S]*phone: otpPhone,[\s\S]*token,[\s\S]*type: 'sms'/)
  assert.match(authPage, /if \(!data\.session\)/)
  assert.match(authPage, /setOtpRequested\(false\)/)
  assert.match(authPage, /signInWithPassword/)
  assert.match(authPage, /supabase\.auth\.signUp/)
  assert.match(authPage, /onClick=\{signOut\}/)
})

test('SMS hook verifies signed payload before forwarding its exact OTP to the configured template', () => {
  const signatureCheck = smsFunction.indexOf('webhook.verify(')
  const providerRequest = smsFunction.indexOf('https://2factor.in/API/V1')

  assert.ok(signatureCheck >= 0 && signatureCheck < providerRequest)
  assert.match(smsFunction, /const phone = event\.user\?\.phone/)
  assert.match(smsFunction, /phoneLength: phone\.length/)
  assert.match(smsFunction, /startsWithPlus: phone\.startsWith\("\+"\)/)
  assert.match(smsFunction, /matchesExpectedFormat: false/)
  assert.match(smsFunction, /encodeURIComponent\(normalizedPhone\)/)
  assert.doesNotMatch(smsFunction, /phoneLength:\s*phone\s*[},]/)
  assert.match(smsFunction, /const otp = event\.sms\?\.otp/)
  assert.match(smsFunction, /encodeURIComponent\(otp\)/)
  assert.match(smsFunction, /encodeURIComponent\(templateName\)/)
  assert.match(smsFunction, /AbortSignal\.timeout\(10000\)/)
  assert.match(smsFunction, /status !== "success"/)
  assert.doesNotMatch(smsFunction, /console\.(?:log|error)\([^)]*\b(?:otp|apiKey|phone)\b/i)
})

test('mobile OTP strings exist in English and Hindi', () => {
  for (const key of [
    'mobileNumber',
    'invalidMobileNumber',
    'sendOtp',
    'verifyOtp',
    'changeMobileNumber',
    'resendOtp',
    'otpSendError',
    'otpVerifyError',
  ]) {
    assert.ok(translations.en[key], `Missing English ${key}`)
    assert.ok(translations.hi[key], `Missing Hindi ${key}`)
  }
})
