import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('cart quantity control presents the accessible prominent remove control without changing its action', () => {
  assert.match(appSource, /<QuantityControl[^>]*prominentRemove/)
  assert.match(appSource, /className="remove-quantity-icon"[^>]*aria-hidden="true"[^>]*focusable="false"/)
  assert.match(appSource, /onClick=\{\(\) => applyQuantity\(0\)\}/)
  assert.match(appSource, /\{t\.remove\}/)
})

test('prominent remove control has visible hover, keyboard-focus, and disabled states', () => {
  assert.match(styles, /\.remove-quantity-prominent:hover/)
  assert.match(styles, /\.remove-quantity-prominent:focus-visible/)
  assert.match(styles, /\.remove-quantity-prominent:disabled/)
  assert.match(styles, /\.remove-quantity-icon/)
})
