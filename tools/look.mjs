import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
const b = await browser()
try {
  let args = process.argv.slice(2)
  const phone = args[0] === 'phone'
  if (phone) args.shift()
  const w = +(process.env.W || (phone ? 390 : 1440)),
    h = +(process.env.H || (phone ? 844 : 900)),
    p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: phone })
  p.on('pageerror', (e) => console.error('ERROR', e))
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.type(), m.text().slice(0, 1800))
  })
  const path = process.env.OUT || '.work/look' + (phone ? '-phone' : '')
  await mkdir(path, { recursive: true })
  await p.goto(base)
  await p.waitForFunction(() => !!window.gp, null, { timeout: 15000 })
  await p.evaluate(async () => await Promise.all([document.fonts.ready, window.gp.world.cars.ready]))
  for (let i = 0; i < Number(process.env.DEMO || 0); i++) await p.click('[data-do=cycle]')
  await p.evaluate((night) => {
    window.gp.freeze()
    window.gp.world.night = night
  }, process.env.NIGHT === '1')
  const times = args.map(Number)
  for (let t of times.length ? times : [-1, 1, 3, 4.2, 5.8, 10, 15, 23, 42, 57, 74, 80]) {
    const data = await p.evaluate((t) => window.gp.scene(t), t)
    await p.screenshot({ path: path + '/' + t + '.jpg', quality: 93 })
    console.log(t, data)
  }
} finally {
  await b.close()
}
