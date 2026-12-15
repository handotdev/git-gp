// Exercise the public UI without writing to GitHub, clipboard or a record store.
// Both calendar endpoints, the leader, the share picker and PNG clipboard are fixtures.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { browser, base } from './browser.mjs'
import { event, pack, unpack } from '../src/replay.ts'
import { demo, raceDay } from '../src/calendar.ts'
import { course, dailyTrack } from '../src/course.ts'
import { time } from '../src/drive.ts'
import { drive } from './challenge.mjs'

const out = process.env.OUT || '.work/finish-tests'
await mkdir(out, { recursive: true })
const b = await browser()
const errors = []
const requested = []
const longest = 'w'.repeat(39)
const track = dailyTrack({ ...demo(), handle: 'orbit-22', origin: 'github' })
const run = drive(course(track))
const player = 'CircuitDriver'
const urlFor = (y) => base + '/#record=a0.' + pack({ ...event([y]), a: [run] })
async function open(y = track, driver = player, clientId) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(17000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/api/calendar?*', (r) => {
    requested.push(new URL(r.request().url()).search)
    return r.fulfill({ json: y })
  })
  await p.route('**/api/record?*', (r) => {
    if (r.request().method() !== 'GET') {
      errors.push('Unexpected POST')
      return r.abort()
    }
    return r.fulfill({
      headers: { Date: new Date(raceDay(y)).toUTCString() },
      json: { day: raceDay(y), clientId, record: clientId ? null : { track: y, run, driver } },
    })
  })
  await p.addInitScript(() => {
    Object.defineProperties(navigator, {
      clipboard: {
        value: {
          async writeText(text) {
            if (window.denyLink) throw new Error('text clipboard blocked')
            window.lastLink = text
          },
          async write([item]) {
            if (window.deny) throw new Error('clipboard blocked')
            if (window.delayCopy) await new Promise((resolve) => (window.finishCopy = resolve))
            window.imageSize = (await item.getType('image/png')).size
          },
        },
      },
      canShare: { value: ({ files }) => !window.noPicker && files?.[0]?.type === 'image/png' },
      share: {
        value: async ({ files: [file], text }) => {
          window.shared = { name: file.name, size: file.size, type: file.type, text }
        },
      },
    })
  })
  return p
}

async function paste(p, field, value) {
  await p.focus(field)
  return p.locator(field).evaluate((input, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    const evt = new ClipboardEvent('paste', { clipboardData: data, cancelable: true, bubbles: true })
    input.dispatchEvent(evt)
    return evt.defaultPrevented
  }, value)
}
async function shot(p, what) {
  await p.evaluate(() => document.fonts.ready)
  return p.screenshot({ path: out + '/' + what + '.jpg', quality: 96, animations: 'disabled' })
}
async function checkCaption(p, name) {
  const layout = await p.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect()
    const owner = box('.track-name')
    return {
      name: document.querySelector('.track-name').innerText,
      belowTime: owner.top > box('.lap h1').bottom,
      gap: innerHeight / 2 - owner.bottom,
      centered: Math.abs((owner.left + owner.right - innerWidth) / 2) < 1,
    }
  })
  assert.equal(layout.name, '@' + name)
  assert(layout.belowTime && layout.centered && layout.gap >= 5 && layout.gap <= 16, JSON.stringify(layout))
}
async function checkActions(p, imageAction = 'Share poster') {
  const choices = await p.locator('.share-choices :is(button,a):visible').allInnerTexts()
  assert.deepEqual(
    choices.map((label) => label.trim()),
    ['Post on X', 'Share link', imageAction, 'Download poster'],
  )
}
// Only this GET uses the deployed standings. The race is a local fixture,
// and even the first navigation to GitHub is intercepted before it leaves.
async function checkSignIn() {
  const config = await fetch(base + '/api/record?user=octocat', { cache: 'no-store' })
  assert.equal(config.status, 200)
  const body = await config.json()
  assert(body.clientId && typeof body.clientId === 'string', 'Sign-in is disabled on this host')
  assert.deepEqual(Object.keys(body).sort(), ['clientId', 'day', 'record'])
  const p = await open(track, player, body.clientId)
  let redirect
  await p.route('https://github.com/**', (r) => {
    redirect = new URL(r.request().url())
    const denied = new URLSearchParams({
      error: 'access_denied',
      state: redirect.searchParams.get('state'),
    })
    return r.fulfill({ status: 302, headers: { location: base + '/?' + denied } })
  })
  await p.goto(urlFor(track))
  await p.click('.finish .toggle')
  await p.click('[data-do=claim]')
  await p.waitForSelector('[data-do=signIn]')
  assert.equal(await p.innerText('.record-badge'), 'New record')
  assert.equal(await p.innerText('[data-do=signIn]'), 'Claim record')
  await checkCaption(p, track.handle)
  await shot(p, 'sign-in')
  await p.setViewportSize({ width: 320, height: 480 })
  assert(
    await p.locator('.record-badge').evaluate((badge) => {
      const edge = badge.getBoundingClientRect()
      const title = badge.querySelector('.lap-status').getBoundingClientRect()
      return title.right < edge.right && title.left > edge.left && edge.top > 0
    }),
  )
  await p.setViewportSize({ width: 390, height: 844 })
  await checkCaption(p, track.handle)
  await shot(p, 'sign-in-phone')
  await p.click('[data-do=signIn]')
  await p.waitForFunction(() => document.querySelector('#toast')?.innerText.includes('not published'))
  assert.equal(redirect.pathname, '/login/oauth/authorize')
  const query = redirect.searchParams
  assert.equal(query.get('client_id'), body.clientId)
  assert.equal(query.get('redirect_uri'), base + '/')
  assert.equal(query.has('scope'), false)
  assert.equal(query.get('code_challenge_method'), 'S256')
  for (const key of ['code_challenge', 'state']) assert.match(query.get(key), /^[\w-]{43}$/)
  assert.equal(new URL(p.url()).search, '')
  const label = await p.innerText('.lap')
  assert(
    label.includes('@' + track.handle) && label.includes(time(run.ms)) && label.includes('Saved locally'),
  )
  await p.close()
  console.log('Public sign-in configuration, GitHub redirect, PKCE and cancellation OK')
}
try {
  const p = await open()
  await p.goto(base)
  await p.fill('#user', '@Someone')
  assert(!(await paste(p, '#user', 'https://github.com.example/Other')))
  assert.equal(await p.inputValue('#user'), '@Someone')
  assert(
    await paste(p, '#user', '  https://github.com/Orbit-22/app/tree/main/readme.md?x=secret#content  '),
  )
  assert.equal(await p.inputValue('#user'), 'Orbit-22')
  assert(!(await p.locator('label[for=user]').evaluate((e) => e.classList.contains('has-prefix'))))
  await p.fill('#user', 'github.com/' + longest + '/repo')
  assert.equal(await p.inputValue('#user'), longest)
  await p.fill('#user', '')
  await p.locator('#user').pressSequentially('github.com/Orbit-22/app')
  assert.equal(await p.inputValue('#user'), 'github.com/Orbit-22/app')
  await p.click('.toggle')
  await p.click('[data-do=cup]')
  assert(await paste(p, '#a', 'www.github.com/Orbit-22/'))
  assert(await paste(p, '#b', 'https://github.com/Champion42?tab=repositories'))
  assert.equal(await p.inputValue('#a'), 'Orbit-22')
  assert.equal(await p.inputValue('#b'), 'Champion42')
  await p.click('article [data-do=close]')
  assert(await paste(p, '#user', 'https://github.com/Orbit-22/?tab=repositories'))
  assert.deepEqual(requested, [])
  await p.press('#user', 'Enter')
  await p.waitForURL(base + '/orbit-22')
  assert.deepEqual(requested, ['?user=orbit-22'])
  await p.goto(base + '/Orbit-22/?night=1')
  await p.waitForURL(base + '/orbit-22?night=1')
  console.log('Paste, replace, keyboard submission and direct night link OK')
  await p.goto(urlFor(track))
  await p.waitForSelector('.finish')
  assert.equal(await p.locator('.finish .byline').getAttribute('href'), 'https://x.com/handotdev')
  const lap = await p.innerText('.lap')
  assert(lap.includes("Today's record"))
  assert(lap.includes('@' + track.handle) && lap.includes('@' + player) && lap.includes(time(run.ms)), lap)
  assert.equal(await p.locator('.record-badge').count(), 0)
  await checkCaption(p, track.handle)
  await shot(p, 'verified')
  await p.click('[data-do=share]')
  await p.waitForSelector('.share-print img:visible')
  await shot(p, 'share')
  const click = (action) => p.click('[data-share=' + action + ']')
  await click('native')
  const shared = await p.evaluate(() => window.shared)
  assert.equal(shared.name, 'git-gp-orbit-22.png')
  assert.equal(shared.type, 'image/png')
  assert(shared.size > 30000)
  const message = `🏁 ${time(run.ms)} on orbit-22’s GitHub track\n\nCan you beat it?\n${base}/orbit-22`
  assert.equal(shared.text, message)
  await checkActions(p)
  const linkButton = p.locator('[data-share=link]')
  const shareLayout = () =>
    p
      .locator('[data-dialog=share] article, .share-print, [data-share=link], [data-share=link] .icon')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
  const beforeCopy = await shareLayout()
  await click('link')
  assert.equal(await p.evaluate(() => window.lastLink), base + '/orbit-22')
  assert.equal(await linkButton.innerText(), 'Link copied')
  assert.equal(await p.innerText('.share-status'), '')
  assert.deepEqual(await shareLayout(), beforeCopy)
  await p.evaluate(() => (window.denyLink = true))
  await click('link')
  const fallback = p.locator('.share-actions input:visible')
  assert.equal(await fallback.inputValue(), base + '/orbit-22')
  assert.equal(await linkButton.innerText(), 'Share link')
  assert(await fallback.evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length))
  assert.equal(await p.locator('.share-actions button:visible').filter({ hasText: /link/i }).count(), 1)
  // Intercept the new tab's first navigation so the test cannot contact X.
  await p
    .context()
    .route('https://x.com/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<title>Local composer fixture</title>' }),
    )
  async function openComposer() {
    const pending = p.context().waitForEvent('page', { timeout: 5000 })
    await click('x')
    const tab = await pending
    await tab.waitForURL('https://x.com/intent/tweet**', { waitUntil: 'domcontentloaded', timeout: 5500 })
    const target = new URL(tab.url())
    assert.equal(await tab.title(), 'Local composer fixture')
    assert(await tab.evaluate(() => window.opener === null))
    await tab.close()
    assert(await p.locator('.share-choices').isVisible())
    assert.equal(await p.locator('.share-x').count(), 0)
    return target
  }
  await p.evaluate(() => (window.delayCopy = true))
  const target = await openComposer()
  await p.evaluate(() => window.finishCopy())
  await p.waitForFunction(() => window.imageSize > 0)
  assert.equal(await p.evaluate(() => window.imageSize), shared.size)
  assert.equal(target.origin + target.pathname, 'https://x.com/intent/tweet')
  assert.equal(target.searchParams.get('text'), message)
  assert(!target.searchParams.has('url'))
  await shot(p, 'composer')
  const download = async (name, action) => {
    const pending = p.waitForEvent('download')
    if (action === 'x') assert.equal((await openComposer()).href, target.href)
    else await click(action)
    const file = await pending
    assert.equal(file.suggestedFilename(), shared.name)
    const path = out + '/' + name + '.png'
    await file.saveAs(path)
    const data = await readFile(path)
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [1800, 2250])
    assert.equal(data.length, shared.size)
    return data
  }
  const poster = await download('named', 'save')
  await p.evaluate(() => {
    window.delayCopy = false
    window.deny = true
    window.noPicker = true
  })
  assert(poster.equals(await download('attachment', 'x')))
  assert.match(await p.innerText('.share-status'), /Attach/)
  await p.click('article [data-do=close]')
  await p.click('[data-do=share]')
  await p.waitForSelector('[data-share=image]:visible')
  await checkActions(p, 'Copy image')
  await p.evaluate(() => (window.deny = false))
  await click('image')
  await p.waitForFunction(() => document.querySelector('.share-status')?.textContent === 'Poster copied')
  await p.click('article [data-do=close]')
  await p.mouse.click(720, 484)
  await p.waitForSelector('[data-do=pause]')
  await p.close()
  console.log(
    'Native share, downloadable and copied poster, direct X tab, fallback attachment, short link and interactive grid OK',
  )
  // The same single button carries a complete challenge on tracks that
  // have no public username URL. Check the recipient gets every lap.
  for (const years of [[demo()], [track, { ...track, handle: 'a-rival' }]]) {
    const sender = await open()
    const legs = years.map((year) => drive(course(year)))
    const cup = { ...event(years), a: legs }
    await sender.goto(base + '/#finish=a' + (legs.length - 1) + '.' + pack(cup))
    await sender.click('[data-do=share]')
    await sender.waitForSelector('.share-print img:visible')
    await checkActions(sender)
    await sender.click('[data-share=link]')
    const link = new URL(await sender.evaluate(() => window.lastLink))
    assert.equal(link.origin, base)
    assert.match(link.hash, /^#gp=/)
    assert.deepEqual(unpack(link.hash.slice(4)), unpack(pack(cup)))
    await sender.close()
  }
  console.log('One Share link action preserves demo and Home & Away challenges')
  const y = { ...track, handle: longest }
  const small = await open(y, longest.toUpperCase())
  await small.goto(urlFor(y))
  await small.waitForSelector('.finish')
  assert.match(await small.innerText('.lap'), new RegExp('@' + longest))
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [1280, 720],
  ]) {
    await small.setViewportSize({ width, height })
    await small.waitForTimeout(160)
    await shot(small, 'long-' + width)
    await checkCaption(small, longest)
    const data = await small.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect()
      return {
        top: box('.lap-label').top,
        bottom: box('.finish-controls').bottom,
        width: document.body.scrollWidth,
      }
    })
    assert(data.top > 0 && data.bottom <= height && data.width <= width, JSON.stringify({ width, ...data }))
  }
  await small.click('[data-do=share]')
  await small.waitForSelector('.share-print img:visible')
  const pending = small.waitForEvent('download')
  await small.click('[data-share=save]')
  await (await pending).saveAs(out + '/long.png')
  if (process.argv.includes('signin')) await checkSignIn()
  assert.deepEqual(errors, [])
  console.log('39-character track and driver at 5 sizes OK')
} finally {
  await b.close()
}
