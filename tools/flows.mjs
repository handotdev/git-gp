import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { demo, iso, DAY } from '../src/calendar.ts'
import { unpack } from '../src/replay.ts'
const b = await browser(),
  out = process.env.OUT || '.work/flows',
  errors = []
await mkdir(out, { recursive: true })
const asFile = (name, v) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v)) })
async function session(phone = false, initial) {
  const p = await b.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: phone,
  })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  if (initial) await p.addInitScript(initial)
  await p.goto(base)
  const state = (v) => p.waitForFunction((v) => window.gp?.view === v, v)
  const wait = (t) =>
    p.waitForFunction(
      (t) =>
        document.querySelector('#toast')?.textContent.includes(t) ||
        document.querySelector('#lookup-note')?.textContent.includes(t),
      t,
    )
  const ready = async () => {
    await p.waitForFunction(() => window.gp)
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
    })
  }
  await ready()
  const click = (a) =>
    p
      .locator('[data-do="' + a + '"]:visible')
      .last()
      .click()
  const advance = (n) => p.evaluate((n) => gp.advance(n), n)
  const submit = async (v) => {
    await p.fill('#user', v)
    await p.press('#user', 'Enter')
  }
  const shot = (key) =>
    p.screenshot({ path: out + '/' + key + '.jpg', quality: 92, animations: 'disabled' })
  const load = async (a, files) => {
    const chosen = p.waitForEvent('filechooser')
    await click(a)
    await (await chosen).setFiles(files)
  }
  const info = () =>
    p.evaluate(() => ({
      view: gp.view,
      leg: gp.leg,
      data: gp.track.cal.data,
      total: gp.track.cal.total,
      active: gp.track.cal.active,
      dialog: gp.dialog,
      slot: gp.slot,
      ms: gp.car.finish,
      intro: gp.intro,
    }))
  return { p, state, ready, click, advance, wait, submit, shot, load, info }
}
try {
  {
    const { p, click, state, advance, shot, load, info, wait, submit } = await session(false, () => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw Error('Storage disabled')
        },
      })
    })
    // A GitHub fixture needs the same UTC day as its record service.
    // Keep this session deterministic and isolated from real standings.
    const today = iso(Date.now())
    const start = iso(Date.parse(today) - 365 * DAY)
    await p.route('**/api/record?*', (route) =>
      route.fulfill({
        headers: { Date: new Date(Date.parse(today) + DAY / 2).toUTCString() },
        json: { day: today, record: null },
      }),
    )
    let lookups = 0
    await p.route('**/api/calendar?*', (route) => {
      const k = new URL(route.request().url()).searchParams.get('user')
      lookups++
      if (k === 'down') return route.abort()
      if (k === 'empty') return route.fulfill({ json: { ...demo(2), start, origin: 'github', handle: k } })
      if (k === 'missing')
        return route.fulfill({
          status: 404,
          json: { error: 'No public GitHub user found under that name.' },
        })
      if (k === 'limited')
        return route.fulfill({
          status: 429,
          json: { error: 'Too many lookups. Try later or import your calendar.' },
        })
      return route.fulfill({ status: 503, body: 'Offline' })
    })
    await submit('@bad/name')
    await wait('Check the GitHub username')
    assert.equal(lookups, 0)
    for (const [k, m] of [
      ['missing', 'No public GitHub user'],
      ['limited', 'Too many lookups'],
      ['down', 'Cannot reach GitHub'],
      ['upstream', 'No calendar service'],
    ]) {
      await submit(k)
      await wait(m)
      assert.equal((await info()).view, 'home')
    }
    await submit('@empty')
    await state('race')
    assert.equal((await info()).total, 0)
    await advance(435)
    await shot('empty')
    await advance(13000)
    await state('podium')
    await click('share')
    assert.equal(new URL(await p.inputValue('#link')).pathname, '/empty')
    await click('close')
    await click('home')
    await p.click('.home .toggle')
    await click('options')
    await click('import')
    await load('select', asFile('malformed.json', { ...demo(), counts: [4] }))
    await wait('365 whole')
    await load('select', asFile('oversized.json', 's'.repeat(262144)))
    await wait('too large')
    await load('select', 'public/sundaze.json')
    await state('race')
    assert.equal((await info()).data.origin, 'import')
    await advance(60)
    await shot('import')
    assert.equal(await p.locator('[data-do=skip]').count(), 0)
    await advance(await p.evaluate(() => gp.gridTicks))
    await advance(3290)
    await p.keyboard.press('p')
    assert.equal((await info()).dialog, 'pause')
    await p.keyboard.press('p')
    assert.equal((await info()).dialog, '')
    await p.keyboard.press('Escape')
    await p.keyboard.press('f')
    assert.equal((await info()).dialog, 'map')
    await click('resume')
    await advance(13000)
    await click('home')
    await p.click('.home .toggle')
    await click('cup')
    await load('pairImport', [asFile('1.json', demo()), asFile('2.json', demo(2))])
    await state('ready')
    await click('start')
    await state('race')
    await advance(14000)
    await click('next')
    await advance(14000)
    await click('share')
    const two = unpack((await p.inputValue('#link')).split('#gp=')[1])
    assert.deepEqual(
      two.tracks.map((t) => t.handle),
      ['sundaze', 'offshore'],
    )
    assert.deepEqual(
      two.tracks.map((t) => t.origin),
      ['import', 'import'],
    )
    await click('close')
    await click('home')
    await p.click('.home .toggle')
    await click('options')
    await load('open', {
      name: 'bad.gp',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(66000),
    })
    await wait('too large')
    await load('open', 'public/sundaze.gp')
    await state('ready')
    assert.equal((await info()).slot, 'b')
    await click('start')
    await state('race')
    await p.evaluate(() => gp.advance(73400, null))
    assert.equal((await info()).dialog, 'timeout')
    await p.keyboard.press('Escape')
    assert.equal((await info()).dialog, 'timeout')
    await click('rematch')
    await advance(12800)
    await click('home')
    await p.evaluate(() => (location.hash = 'gp=gp1.BAD.broken'))
    await wait('Invalid replay')
    assert.equal((await info()).view, 'home')
    await p.close()
    console.log('Denied storage, fixture errors, imports, timeout and challenge recovery OK')
  }
  {
    const { p, click, state, advance, info, ready } = await session(true)
    assert.deepEqual(await p.locator('.home [data-do=example]').allTextContents(), ['Race demo track'])
    assert.equal(await p.locator('.home [data-do=example] svg').count(), 0)
    assert.equal(await p.locator('[data-do=open],[data-do=import]').count(), 0)
    await click('example')
    await state('race')
    assert.equal((await info()).data.handle, 'sundaze')
    await p.goto(base + '/?reel=1')
    await ready()
    await p.click('[data-studio=race]')
    await state('race')
    assert.equal((await info()).data.handle, 'sundaze')
    await advance(15300)
    await p.click('.finish .toggle')
    await click('reel')
    await p.waitForSelector('.studio')
    await p.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
    })
    await p.click('[data-studio=link]')
    const link = await p.inputValue('[aria-label="Film link"]')
    await p.goto(link)
    await p.waitForSelector('.studio')
    await p.reload()
    await ready()
    await p.waitForSelector('.studio')
    assert.equal(p.url(), link)
    await p.click('[data-studio=close]')
    assert.equal((await info()).view, 'ready')
    await p.close()
    console.log('Solo demo action, direct film link, clipboard fallback, share and refresh OK')
  }
  {
    const p = await b.newPage({ viewport: { width: 370, height: 670 } })
    await p.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : orig.call(this, type, ...args)
      }
    })
    await p.goto(base)
    await p.click('.home [data-do=example]')
    await p.waitForSelector('[data-do=retry]')
    assert.match(await p.innerText('article'), /WebGL 2/)
    await p.screenshot({ path: out + '/fallback.jpg' })
    await p.close()
    console.log('WebGL unavailable screen OK')
  }
  if (process.argv.includes('live')) {
    const { p, info, submit, state, advance, click, shot } = await session()
    for (const name of [
      'torvalds',
      'octocat',
      ...(process.env.GP_PROFILE ? [process.env.GP_PROFILE] : []),
    ]) {
      await submit('@' + name)
      await state('race')
      const c = await info()
      assert.equal(c.data.origin, 'github')
      assert.equal(c.data.handle, name)
      assert.equal(c.data.counts.length, 365)
      assert.equal(c.data.start, iso(Date.now() - 365 * DAY))
      await advance(139)
      await shot(name + '-grid')
      await advance(300)
      await shot(name + '-city')
      await advance(3868)
      await shot(name + '-chase')
      await advance(13500)
      console.log('Live', name, c.data.start, c.total, c.active, (await info()).ms)
      await click('home')
    }
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
