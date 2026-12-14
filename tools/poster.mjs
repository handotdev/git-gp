import { browser, base } from './browser.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unpack } from '../src/replay.ts'
const out = process.env.OUT || '.work'
await mkdir(out, { recursive: true })
const b = await browser()
try {
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } })
  await p.goto(base)
  p.on('pageerror', console.error)
  await p.waitForFunction(() => window.gp)
  await p.evaluate(async () => {
    await window.gp.assets
    window.gp.freeze()
  })
  for (let i = 0; i < 3; i++) {
    const el = p.locator('[data-do="example"]')
    await el.click()
    await p.evaluate(() => window.gp.advance(16000))
    const downloaded = p.waitForEvent('download', { timeout: 14000 })
    await p.click('[data-do=share]')
    await p.click('[data-share=save]')
    const file = await downloaded
    const name = ['city-sprint', 'harbour-run', 'offshore'][i]
    assert.equal(file.suggestedFilename(), 'git-gp-' + name + '.png')
    const target = out + '/' + file.suggestedFilename()
    await file.saveAs(target)
    const png = await readFile(target)
    assert.equal(png.toString('ascii', 1, 4), 'PNG')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1800, 2250])
    const pending = p.waitForEvent('download')
    await p.click('article [data-do=close]')
    await p.click('.finish .toggle')
    await p.locator('[data-do=file]').click()
    const tape = await pending
    assert.equal(tape.suggestedFilename(), name + '.gp')
    const save = out + '/' + tape.suggestedFilename()
    await tape.saveAs(save)
    const cup = unpack(await readFile(save, 'utf8'))
    assert.equal(cup.a[0].ms, await p.evaluate(() => gp.car.finish))
    console.log(file.suggestedFilename(), tape.suggestedFilename(), cup.a[0].ms)
    await p.locator('[data-do=home]').first().click()
    await p.evaluate((n) => gp.selectDemo(n % 3), i + 1)
  }
} finally {
  await b.close()
}
