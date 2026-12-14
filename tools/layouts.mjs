import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { drive } from './challenge.mjs'
import { pack, event } from '../src/replay.ts'
const root = process.env.OUT || '.work/layouts'
const problems = {},
  errors = []
const b = await browser()
const full = process.env.FULL === '1'
const widths = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [540, 580],
  [568, 320],
  [667, 375],
  [740, 375],
  [844, 390],
  [1024, 460],
  [768, 1024],
  [980, 745],
  [1024, 600],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1536, 864],
  [1680, 1050],
  [1920, 900],
  [2560, 1080],
  [3440, 1440],
]
const y = {
  ...demo(),
  handle: 'a123456789b123456789c123456789d12345678',
  origin: 'import',
  counts: Array(365).fill(2147483647),
}
widths.push(
  [360, 640],
  [364, 590],
  [412, 915],
  [480, 545],
  [540, 640],
  [560, 580],
  [686, 560],
  [756, 390],
  [812, 375],
  [932, 430],
  [1180, 820],
  [1280, 960],
  [1600, 670],
)
const pair = event([y, { ...y, handle: 'a'.repeat(39) }])
pair.a = pair.tracks.map((t) => drive(course(t), 1))
pair.b = pair.tracks.map((t) => drive(course(t), -1))
function report(k, warnings) {
  for (const warning of warnings) (problems[warning] ??= []).push(k)
}
try {
  for (const [width, height] of widths) {
    const id = width + 'x' + height
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue
    const path = root + '/' + id
    await mkdir(path, { recursive: true })
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: width <= 844,
      reducedMotion: 'no-preference',
    })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log('error', e.message)
    })
    p.setDefaultTimeout(8000)
    await p.goto(base)
    await p.waitForFunction(() => window.gp)
    await p.evaluate(async () => {
      await window.gp.assets
      window.gp.freeze()
      window.gp.scene(-1)
    })
    const click = (a) =>
      p
        .locator('[data-do="' + a + '"]:visible')
        .last()
        .click()
    const load = async (hash) => {
      await p.evaluate((hash) => (location.hash = hash), hash)
      await p.waitForFunction(() => !location.hash.startsWith('#gp='))
      await p.evaluate(() => window.dispatchEvent(new Event('resize')))
    }
    const play = (n) => p.evaluate((n) => window.gp.advance(n), n)
    const shot = async (key) => {
      const warnings = await p.evaluate((key) => {
        const ret = new Set(),
          q = (s) => document.querySelector(s)
        const W = innerWidth,
          H = innerHeight
        const bound = (el) => el?.getBoundingClientRect()
        const collision = (a, b) =>
          a?.width > 0 &&
          b?.width > 0 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1 &&
          a.left < b.right - 1 &&
          a.right > b.left + 1
        const controls = [
          ...document.querySelectorAll(
            'button,a[data-share],.byline,.field,.hero p,.lap p,h1,article h2,.overline,.word,.entry .fine,.signature,#user',
          ),
        ].filter((n) => !n.closest('[inert]') && bound(n).width)
        for (const [i, el] of controls.entries()) {
          const box = bound(el)
          if (
            box.left < -0.1 ||
            box.right > W + 0.1 ||
            (!q('article') && (box.top < -0.1 || box.bottom > H + 0.1))
          )
            ret.add('offscreen')
          for (const b of controls.slice(i + 1)) {
            if (collision(box, bound(b)))
              ret.add('collision ' + (el.dataset.do || el.tagName) + ' / ' + (b.dataset.do || b.tagName))
          }
        }
        if (!q('.veil') && q('.page:not(.home)')) {
          const w = window.gp.world.gridSize(),
            height = (w / 53) * 7,
            center = H / 2 + bound(q('#hud')).top
          const finish = !!q('.finish')
          // The results grid starts at mid-screen and has no axes.
          const above = finish ? 0 : H < 520 ? 45 : W < 640 ? 57 : 64
          const grid = {
            width: w,
            top: finish ? center : center - height / 2 - above,
            bottom: finish ? center + height : center + height / 2 + (H < 520 ? 0 : W < 640 ? 29 : 34),
            left: (W - w) / 2,
            right: (W + w) / 2,
          }
          // Text near the edges can safely share a baseline with a central heading.
          for (const e of controls) {
            const r = bound(e)
            if (collision(r, grid)) {
              if (r.left >= W * 0.32 && r.right <= W * 0.68 && r.bottom < center - height / 2 - 21) continue
              if (!finish && r.left >= W * 0.35 && r.right <= W * 0.75 && r.top > center + height / 2 + 8)
                continue
              ret.add('grid ' + (e.dataset.do || e.className || e.tagName))
            }
          }
        }
        if (q('article')?.scrollWidth > q('article')?.clientWidth + 1) ret.add('dialog overflow')
        return [...ret]
      }, key)
      report(id + '-' + key, warnings)
      if (!process.env.CHECKS)
        await p.screenshot({ path: path + '/' + key + '.jpg', quality: 91, animations: 'disabled' })
    }
    await shot('0')
    if (full) {
      for (const [i, a] of ['cup', 'guide', 'options', 'import'].entries()) {
        await p.click('.home .toggle')
        if (a === 'import') await click('options')
        await click(a)
        await shot(String(i + 1))
        await click('close')
      }
    }
    await click('example')
    await p.waitForFunction(() => window.gp.view === 'race')
    if (full) {
      for (const [n, label] of [
        [100, 5],
        [712, 6],
        [1492, 7],
        [355, 8],
      ]) {
        await play(n)
        await shot(String(label))
      }
      await click('pause')
      await shot('9')
      await click('options')
      await shot('9-settings')
      await click('close')
      await click('raceMenu')
      await shot('9-tools')
      await click('close')
      await click('resume')
    }
    await play(12540)
    await shot('10')
    if (full) {
      await click('share')
      await p.waitForSelector('.share-print img:visible')
      await shot('11')
      await click('close')
    }
    await load('gp=' + pack({ ...pair, a: [], b: [] }))
    await play(0)
    await shot('12')
    await load('gp=' + pack({ ...pair, b: [] }))
    await play(0)
    await shot('13')
    await load('gp=' + pack(pair))
    await play(0)
    await shot('14')
    await click('scores')
    await shot('14-splits')
    await click('close')
    await play(0)
    await shot('15')
    await load('gp=' + pack({ ...event([demo()]), a: [drive(course(demo()))], demo: true }))
    await play(0)
    await shot('16')
    console.log(id, 'OK')
    await p.close()
  }
  await writeFile(root + '/problems.json', JSON.stringify(problems, null, 2))
  console.log(problems)
  assert.deepEqual(errors, [])
  if (process.env.CHECKS) assert.deepEqual(problems, {})
} finally {
  await b.close()
}
