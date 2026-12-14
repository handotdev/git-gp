import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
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
    await p.locator('[data-do=poster]').click()
    const file = await downloaded
    await file.saveAs('.work/' + file.suggestedFilename())
    console.log(file.suggestedFilename())
    await p.locator('[data-do=home]').first().click()
    await p.evaluate((n) => gp.selectDemo(n % 3), i + 1)
  }
} finally {
  await b.close()
}
