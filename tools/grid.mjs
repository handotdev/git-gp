import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { browser, base } from './browser.mjs'
import { Replay, pack, unpack } from '../src/replay.ts'
import { course } from '../src/course.ts'
import { GRID_BACK, HZ } from '../src/drive.ts'

// Use the running game's key and pointer handlers. The test controls when
// the next physics tick happens so every part of the fade can be inspected.
const root = process.env.OUT || '.work/grid'
const b = await browser(),
  errors = []
const durations = new Set()
try {
  for (const [width, height, night, reduced] of [
    [1440, 900, false, false],
    [1280, 720, true, false],
    [390, 844, false, true],
    [568, 320, true, true],
  ]) {
    const touch = width < 640
    const dir = root + '/' + width
    await mkdir(dir, { recursive: true })
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    p.setDefaultTimeout(9200)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 590))
    })
    await p.goto(base + (night ? '/?night=1' : '/'))
    await p.waitForFunction(() => window.gp?.view === 'home')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
    })
    const kb = p.keyboard
    const shot = (id) =>
      p.screenshot({ path: dir + '/' + id + '.jpg', quality: 96, animations: 'disabled' })
    const advance = (ticks, driver = null) =>
      p.evaluate(
        ([n, driver]) => {
          gp.advance(n, driver)
          return { time: gp.gridTicks, intro: gp.intro, c: gp.car, signal: Array.from(gp.world.signal) }
        },
        [ticks, driver],
      )
    await p.click('[data-do=example]')
    await p.waitForFunction(() => gp.view === 'race')
    const start = await advance(0)
    const sec = start.time / HZ + start.intro
    durations.add(sec)
    assert(sec >= 9.3 && sec <= 11.11)
    assert.equal(await p.locator('.skip,[data-do=skip]').count(), 0)
    await kb.press('Enter')
    await kb.press('r')
    assert.deepEqual(await advance(0), start)
    await kb.press('Escape')
    assert.equal(await p.locator('[data-do=rematch]').count(), 0)
    assert.deepEqual(await advance(250), start)
    await kb.press('Escape')
    const three = await advance(Math.round((6.88 - start.intro) * HZ))
    assert.deepEqual(three.signal, [1, 1, 1, 0, 0])
    await shot(1)
    const hold = await advance(three.time - HZ)
    assert.deepEqual(hold.signal, [1, 1, 1, 1, 1])
    await shot(2)
    if (touch) {
      const brake = await p.locator('[data-key=ArrowDown]').boundingBox()
      await p.mouse.move(brake.x + brake.width / 2, brake.y + brake.height / 2)
      await p.mouse.down()
    } else await kb.down('ArrowDown')
    const half = await advance(77)
    assert(half.signal.every((v) => v > 0.43 && v < 0.53))
    assert(half.c.s === 0 && half.c.ticks === 0)
    await shot(3)
    const dim = await advance(25)
    assert(dim.signal.every((v) => v > 0.09 && v < 0.13))
    await shot(4)
    const go = await advance(dim.time)
    assert(go.signal.every((v) => v === 0))
    assert.equal(go.c.ticks, 0)
    await shot(5)
    const back = await advance(211)
    assert(back.c.s < -7 && back.c.v < -10)
    await shot(6)
    const edge = await advance(610)
    assert.equal(edge.c.s, GRID_BACK)
    assert.equal(edge.c.v, 0)
    await shot(7)
    if (touch) await p.mouse.up()
    else {
      await kb.up('ArrowDown')
      await kb.down('ArrowUp')
    }
    const up = await advance(610)
    assert(up.c.s > 108 && up.c.v > 47)
    if (!touch) await kb.up('ArrowUp')
    await kb.down('s')
    const slow = await advance(90)
    assert(slow.c.v > 0 && slow.c.v < up.c.v - 13)
    const stop = await advance(150)
    assert.equal(stop.c.v, 0)
    const away = await advance(246)
    assert(away.c.v < 0 && away.c.s < stop.c.s - 9)
    await shot(8)
    await kb.press('v')
    await advance(70)
    await shot(9)
    await kb.up('s')
    await kb.press('v')
    await advance(18500, 0)
    const cup = unpack(pack(await p.evaluate(() => gp.cup)))
    const trial = cup.a[0]
    assert(trial.reverse)
    const race = new Replay(course(cup.tracks[0]), trial)
    // Independent Chrome and Node math implementations can differ by a
    // few picometres. The recorded finish must still be millisecond exact.
    assert(Math.abs(race.samples[211].s - back.c.s) < 1e-7)
    assert(Math.abs(race.samples[away.c.ticks].s - away.c.s) < 1e-7)
    assert.equal(race.result.finish, trial.ms)
    await writeFile(dir + '/reverse.gp', pack(cup))
    console.log(
      width,
      'grid',
      sec.toFixed(3),
      'fade midpoint',
      half.signal[0].toFixed(2),
      'reverse to',
      edge.c.s,
      'drive to',
      stop.c.s.toFixed(1),
      'back to',
      away.c.s.toFixed(1),
      'verified',
      trial.ms,
    )
    await p.close()
  }
  assert(durations.size > 1)
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
