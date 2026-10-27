import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createSessionRestoreDiagnostic,
  logSessionRestoreFailure,
} from '../src/services/sessionRestoreDiagnostic.js'

test('session restore diagnostic contains only safe structured fields', () => {
  assert.deepEqual(
    createSessionRestoreDiagnostic(
      new TypeError('Failed to fetch'),
      '2026-10-24T12:00:00.000Z',
    ),
    {
      operation: 'auth.getSession.initialRestore',
      errorName: 'TypeError',
      errorMessage: 'Failed to fetch',
      timestamp: '2026-10-24T12:00:00.000Z',
    },
  )
})

test('session restore diagnostic redacts URLs and credential-like text', () => {
  const diagnostic = createSessionRestoreDiagnostic(
    new Error('Request to https://example.supabase.co/auth/v1/token failed: authorization=Bearer abcdefghijklmnop.abcdefghijklmnop.abcdefghijklmnop'),
  )

  assert.doesNotMatch(JSON.stringify(diagnostic), /example\.supabase\.co|abcdefghijklmnop|authorization=Bearer/i)
  assert.match(diagnostic.errorMessage, /\[redacted-url\]/)
  assert.match(diagnostic.errorMessage, /authorization=\[redacted\]/i)
})

test('session restore logging is disabled outside development', () => {
  const entries = []
  logSessionRestoreFailure(new Error('Failed to fetch'), false, (...args) => entries.push(args))
  assert.deepEqual(entries, [])
})

test('session restore logging emits the structured diagnostic only in development', () => {
  const entries = []
  logSessionRestoreFailure(new TypeError('Failed to fetch'), true, (...args) => entries.push(args))

  assert.equal(entries.length, 1)
  assert.equal(entries[0][0], '[Navira diagnostic]')
  assert.deepEqual(
    Object.keys(entries[0][1]),
    ['operation', 'errorName', 'errorMessage', 'timestamp'],
  )
  assert.equal(entries[0][1].operation, 'auth.getSession.initialRestore')
  assert.equal(entries[0][1].errorName, 'TypeError')
  assert.equal(entries[0][1].errorMessage, 'Failed to fetch')
})
