// Shared two-context helper for dev diagnostics. The production certification
// command (pair.mjs) remains independent of gp and these test hooks.
import { base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'

export async function drivers(b, { phone = false, origin = base, night = false, init, soloRead } = {}) {
  const errors = [],
    opened = [[], []],
    finished = [[], []]
  const out = process.env.OUT || '.work/two-drivers'
  await mkdir(out, { recursive: true })
  async function page(i) {
    const small = phone && i === 1
    const p = await b.newPage({
      viewport: small ? { width: 390, height: 844 } : { width: 1180, height: 740 },
      isMobile: small,
      hasTouch: small,
      deviceScaleFactor: small ? 2 : 1,
    })
    p.setDefaultTimeout(18000)
    p.on('request', (r) => {
      if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/record' && soloRead?.(i)) return
      if (new URL(r.url()).pathname.match(/^\/api\/(record|oauth|claim)/))
        errors.push('unexpected record request')
    })
    p.on('pageerror', (e) =>
      errors.push(e.name + ': ' + e.message.split('#')[0].replace(/[\w-]{32,}/g, '[private]')),
    )
    p.on('websocket', (ws) => {
      if (!ws.url().endsWith('/api/race')) return
      ws.on('framereceived', (e) => {
        const m = JSON.parse(e.payload)
        if (m.t === 'seat') opened[i].push(m.seat)
        if (m.t === 'status' && m.outcome) finished[i].push(m.outcome)
      })
    })
    await p.addInitScript(() => {
      localStorage.setItem('gp.ghost', '0')
      window.scoreKeys = () =>
        Object.keys(localStorage)
          .filter(
            (k) =>
              ![
                'gp.motion',
                'gp.music',
                'gp.sound',
                'gp.night',
                'gp.quality',
                'gp.gas',
                'gp.ghost',
              ].includes(k),
          )
          .sort()
    })
    await init?.(p, i)
    return p
  }
  const a = await page(0),
    c = await page(1)
  const both = (f) => Promise.all([a, c].map(f))
  const screenshot = (p, k) =>
    p.screenshot({
      path: out + '/' + k + '.jpg',
      quality: 91,
      style: 'dialog input{color:transparent!important;background:#eceee8!important}',
    })
  const choose = () => a.locator('.player-choice label').nth(1).click()
  const host = async () => {
    await choose()
    await a.click('.home [data-do=example]')
    const link = await a.locator('dialog input').inputValue()
    assert(new URL(link).origin === origin)
    return link
  }
  const join = async () => {
    const link = await host()
    await c.goto(link)
    await c.click('[data-pit=join]')
    await a.waitForSelector('[data-pit=ready]:enabled')
    assert.deepEqual(opened, [[0], [1]])
  }
  const launch = async () => {
    await a.click('[data-pit=ready]')
    await both(async (p, i) => {
      await p.waitForSelector('.race-tools')
      if (!phone || !i) await p.keyboard.down('w')
      await p.waitForFunction(() => gp.car.ticks >= 6)
    })
  }
  const close = async () => {
    for (const p of [a, c]) if (!p.isClosed()) await p.close()
    assert.deepEqual(errors, [])
  }
  await a.goto(origin + (night ? '/?night=1' : '/'))
  return { a, c, both, choose, host, join, launch, close, opened, finished, screenshot }
}
