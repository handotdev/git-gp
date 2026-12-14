// Capture the game's real downloadable assets for a local demo session.
// First generate film.gp and challenge.gp with tools/twin.mjs.
import { browser, base } from './browser.mjs'
import { readFile, copyFile, mkdir } from 'node:fs/promises'
import { unpack } from '../src/replay.ts'
import { time } from '../src/drive.ts'
import assert from 'node:assert/strict'
const input = process.env.OUT || '.work/qualifying'
const [film, challenge] = await Promise.all(
  ['film', 'challenge'].map((k) => readFile(input + '/' + k + '.gp', 'utf8')),
)
const race = unpack(film),
  handle = race.tracks[0].handle
assert.equal(race.b[0].demo, true)
await mkdir('media', { recursive: true })
const dest = 'media/' + handle
const b = await browser()
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
  const error = []
  p.on('pageerror', (e) => {
    error.push(e.message)
    console.error(e.message)
  })
  p.setDefaultTimeout(15000)
  const start = base + '/' + (process.env.NIGHT ? '?night=1' : '')
  await p.goto(start + '#gp=' + challenge)
  await p.waitForSelector('[data-do=start]')
  assert.match(await p.innerText('.hero'), /computer ghost/)
  assert.equal(await p.innerText('.hero h1'), time(race.b[0].ms))
  await p.screenshot({ path: input + '/hero.jpg', quality: 94 })
  await copyFile(input + '/challenge.gp', dest + '-demo.gp')
  await p.goto(start + '#finish=b0.' + film)
  const poster = p.waitForEvent('download')
  await p.click('[data-do=share]')
  await p.click('[data-share=save]')
  await (await poster).saveAs(dest + '-poster.png')
  await p.goto(start + '#reel=' + film)
  await p.locator('[data-studio=play]').waitFor()
  await p.locator('[data-studio=save]:enabled').waitFor()
  const downloaded = p.waitForEvent('download', { timeout: 135000 })
  await p.click('[data-studio=save]')
  const file = await downloaded
  const path = dest + '-demo.' + file.suggestedFilename().split('.').at(-1)
  await file.saveAs(path)
  await p.click('[data-studio=race]')
  await p.waitForSelector('.race-tools')
  await p.reload()
  await p.waitForSelector('[data-do=start]')
  assert.match(await p.innerText('.hero'), /computer ghost/)
  assert.equal(await p.innerText('.hero h1'), time(race.b[0].ms))
  assert.deepEqual(error, [])
  console.log(path, 'poster, film, challenge and refreshed target verified')
} finally {
  await b.close()
}
