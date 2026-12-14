import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byteRange } from '../server/assets.mjs'

test('fallback movie supports an initial probe, seeking, tail and out-of-range requests', () => {
  assert.deepEqual(byteRange('bytes=0-1', 800), { start: 0, end: 1 })
  assert.deepEqual(byteRange('bytes=-17', 800), { start: 783, end: 799 })
  assert.deepEqual(byteRange('bytes=43-', 800), { start: 43, end: 799 })
  assert.deepEqual(byteRange('bytes=100-800', 800), { start: 100, end: 799 })
  assert.equal(byteRange('bytes=950-', 800), false)
  assert.equal(byteRange('bytes=120-93', 800), false)
  assert.equal(byteRange('bytes=-0', 800), false)
  assert.equal(byteRange('bytes=1-4,7-8', 800), undefined)
  assert.equal(byteRange(undefined, 800), undefined)
})
