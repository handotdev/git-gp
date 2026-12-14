import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byteRange } from '../server/assets.mjs'
import { readFile } from 'node:fs/promises'
import { favicon } from '../src/identity.ts'

test('the tab, browser fallback and phone icons ship in the declared formats', async () => {
  const read = (name) => readFile(new URL('../public/' + name, import.meta.url))
  assert.equal((await read('icon.svg')).toString().trim(), favicon)
  function png(file, size) {
    assert.equal(file.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(file.readUInt32BE(16), size)
    assert.equal(file.readUInt32BE(20), size)
  }
  png(await read('apple-touch-icon.png'), 180)
  const ico = await read('favicon.ico')
  assert.equal(ico.readUInt16LE(2), 1)
  assert.equal(ico.readUInt16LE(4), 3)
  for (const [i, size] of [16, 32, 48].entries()) {
    const entry = 6 + i * 16
    assert.equal(ico[entry], size)
    assert.equal(ico[entry + 1], size)
    const offset = ico.readUInt32LE(entry + 12)
    png(ico.subarray(offset, offset + ico.readUInt32LE(entry + 8)), size)
  }
})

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
