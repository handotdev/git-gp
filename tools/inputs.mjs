import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { GRID_BACK, idle, pilot, tick } from '../src/drive.ts'
import { Replay, pack, keys, code } from '../src/replay.ts'

const b = await browser(),
  root = process.env.OUT || '.work/inputs'
await mkdir(root, { recursive: true })
const t = course(demo()),
  errors = []
async function ready(width, height, touch = false, reduced = false) {
  const p = await b.newPage({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: 1,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  p.setDefaultTimeout(7600)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 420))
  })
  await p.goto(base)
  await p.waitForFunction(() => window.gp?.view === 'home')
  await p.evaluate(async () => {
    await window.gp.assets
    window.gp.freeze()
  })
  const click = (k) => p.click('[data-do="' + k + '"]:visible')
  const goto = async () => {
    await click('example')
    await p.waitForFunction(() => window.gp.view === 'race')
  }
  const car = () => p.evaluate(() => window.gp.car)
  const step = (n) =>
    p.evaluate((n) => {
      window.gp.advance(n, null)
      return window.gp.car
    }, n)
  const shot = (id) => p.screenshot({ path: root + '/' + id + '.jpg', quality: 94 })
  const report = async (name) => {
    const cup = await p.evaluate(() => window.gp.cup)
    const playback = new Replay(t, cup.a[0])
    const r = playback.result
    console.log(
      name,
      r.finish,
      'ms',
      r.hits,
      'hits',
      r.boosts,
      'boosts',
      Math.round(r.peak * 3.6),
      'km/h',
      pack(cup).length,
      'link bytes',
    )
    await writeFile(root + '/' + name + '.gp', pack(cup))
    return r
  }
  return { p, shot, step, car, click, goto, report }
}
async function restartLights(p, step) {
  const count = await p.evaluate(() => gp.gridTicks)
  assert(count >= 450 && count <= 675)
  const before = await step(count - 1)
  assert.equal(before.ticks, 0)
  assert.deepEqual(await p.evaluate(() => Array.from(gp.world.signal)), [1, 1, 1, 1, 1])
  await step(1)
  assert.deepEqual(await p.evaluate(() => Array.from(gp.world.signal)), [0, 0, 0, 0, 0])
}
async function keyboard() {
  const { p, shot, step, car, click, goto, report } = await ready(1440, 900)
  const kb = p.keyboard
  await p.click('.home .toggle')
  await click('options')
  await p.check('#sound')
  await click('close')
  await p.click('.home .toggle')
  await click('options')
  assert(await p.locator('#sound').isChecked())
  await click('close')
  await goto()
  await kb.down('w')
  let c = await step((await p.evaluate(() => gp.gridTicks)) + 120)
  assert.equal(c.ticks, 120)
  assert(c.v > 13)
  await kb.down('ArrowLeft')
  c = await step(77)
  assert(c.u < 0)
  // Neither tapping C between frames nor holding it while steering may
  // inject a recovery into the driver's input tape.
  const expected = { ...c }
  await kb.press('c')
  await kb.down('c')
  c = await step(15)
  await kb.up('c')
  for (let i = 0; i < 15; i++) tick(expected, t, { ...idle(), gas: true, turn: -1 })
  assert.equal(c.resets, 0)
  for (const key of ['s', 'u', 'v', 'side', 'turn']) assert(Math.abs(c[key] - expected[key]) < 1e-7, key)
  await kb.up('ArrowLeft')
  await kb.press('Escape')
  const stopped = await step(120)
  assert.deepEqual(c, stopped)
  await kb.press('Escape')
  c = await step(560)
  await kb.down('ArrowDown')
  const slowed = await step(45)
  await kb.up('ArrowDown')
  assert(slowed.v < c.v)
  await kb.press('Escape')
  await click('raceMenu')
  await click('recover')
  const reset = await step(1)
  assert.equal(reset.resets, 1)
  assert.equal(reset.s, slowed.safe)
  assert.equal(reset.ticks, slowed.ticks + 1)
  assert(reset.s > 0 && reset.s < slowed.s)
  await kb.down('d')
  for (let j = 0; j < 130; j++) {
    c = await step(3)
    if (c.hit) break
  }
  assert(c.hits >= 1)
  await step(7)
  await shot('rail')
  await kb.up('d')
  await kb.up('w')
  // Approach each kerb on the straight, stop off-centre, then keep
  // braking all the way back to the end of the starting grid.
  for (const [brake, steer] of [
    ['s', 'a'],
    ['ArrowDown', 'ArrowRight'],
  ]) {
    await kb.press('r')
    await restartLights(p, step)
    await kb.down('w')
    await step(130)
    await kb.down(steer)
    await step(95)
    await kb.up(steer)
    await step(65)
    await kb.up('w')
    await kb.down(brake)
    const parked = await step(151)
    assert.equal(parked.v, 0)
    assert(Math.abs(parked.u) > 5.5)
    const back = await step(1600)
    assert.equal(back.s, GRID_BACK)
    assert.equal(back.v, 0)
    assert.equal(back.resets, 0)
    assert(Math.abs(back.u - parked.u) < 0.01)
    await shot('back-' + brake)
    await kb.up(brake)
  }
  await kb.down('w')
  await kb.press('r')
  await restartLights(p, step)
  c = await step(60)
  assert(c.ticks === 60 && c.v > 3 && c.hits === 0)
  await kb.up('w')
  await kb.down('ArrowUp')
  await step(18000)
  const straight = await report('throttle')
  await kb.up('ArrowUp')
  await click('rematch')
  await restartLights(p, step)
  await kb.down('w')
  let turn = 0,
    braking = false,
    brakes = 0,
    changes = 0
  c = await car()
  const key = (t) => (t === 1 ? 'd' : 'a')
  const edges = []
  const snapshots = [90, 736, 1130, 1870, 2300, 3085, 3990, 4690]
  while (!c.finish && c.ticks < 13000) {
    const k = pilot(c, t)
    const next = Math.abs(k.turn) > 0.42 ? Math.sign(k.turn) : 0
    if (k.brake !== braking) {
      if (k.brake) {
        await kb.down('s')
        brakes++
      } else await kb.up('s')
      braking = k.brake
    }
    if (next !== turn) {
      if (turn) await kb.up(key(turn))
      if (!next) await kb.up('ShiftLeft')
      if (next) {
        await kb.down(key(next))
        if (!turn) await kb.down('ShiftLeft')
      }
      turn = next
      changes++
    }
    for (let i = 0; i < 6; i++)
      edges.push(code({ gas: true, brake: braking, turn, drift: !!turn, reset: false }))
    c = await step(6)
    if (c.s > snapshots[0]) await shot('control-' + snapshots.shift())
  }
  assert(c.finish)
  if (braking) await kb.up('s')
  await kb.up('w')
  await kb.up('ShiftLeft')
  if (turn) await kb.up(key(turn))
  await step(488)
  await shot('keyboard')
  const clean = await report('keys')
  const reference = await p.evaluate(() => gp.cup.a[0])
  assert(clean.hits === 0 && clean.finish < straight.finish - 20000 && clean.boosts > 4 && brakes > 5)
  console.log(
    'Steering transitions',
    changes,
    'brakes',
    brakes,
    'improvement',
    straight.finish - clean.finish,
  )
  // Feed the same throttle and steering changes back through real key
  // events. The whole recording must match, including every boost release.
  const tape = edges.slice(0, Buffer.from(reference.keys, 'base64url').length)
  for (const binding of ['ShiftLeft', 'ShiftRight', 'overlap']) {
    await click('rematch')
    await restartLights(p, step)
    let held = new Set(),
      swaps = 0
    for (let i = 0; i < tape.length;) {
      const input = keys(tape[i])
      let end = i + 1
      while (end < tape.length && tape[end] === tape[i]) end++
      const wanted = new Set()
      if (input.gas) wanted.add('w')
      if (input.brake) wanted.add('s')
      if (input.turn) wanted.add(key(input.turn))
      const primary = binding === 'overlap' ? (swaps % 2 ? 'ShiftRight' : 'ShiftLeft') : binding
      if (input.drift) wanted.add(primary)
      for (const v of wanted) if (!held.has(v)) await kb.down(v)
      for (const v of held) if (!wanted.has(v)) await kb.up(v)
      held = wanted
      if (binding === 'overlap' && input.drift && end - i >= 8) {
        const second = primary === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft'
        const half = Math.floor((end - i) / 2)
        await step(half)
        await kb.down(second)
        await step(2)
        await kb.up(primary)
        held.delete(primary)
        held.add(second)
        swaps++
        await step(end - i - half - 2)
      } else await step(end - i)
      i = end
    }
    for (const v of held) await kb.up(v)
    await step(488)
    if (binding === 'overlap') assert(swaps > 10)
    const recorded = await p.evaluate(() => gp.cup.a[0])
    assert.equal(recorded.keys === reference.keys, true, binding + ' changed the input tape')
    assert.equal(recorded.ms, reference.ms)
    console.log(
      binding,
      'drift matched',
      tape.length,
      'ticks and',
      clean.boosts,
      'boosts',
      swaps,
      'handoffs',
    )
  }
  await click('rematch')
  await restartLights(p, step)
  await kb.down('w')
  await step(345)
  await kb.down('Space')
  await kb.down('d')
  const tap = await step(1)
  assert(tap.turn > 0 && tap.turn < 0.035)
  const space = await step(28)
  assert.equal(space.slip, 0)
  await kb.down('ShiftRight')
  const shift = await step(13)
  assert(shift.slip > 0)
  console.log(
    'Progressive steering and Shift-only drift OK. First step',
    tap.turn,
    'Space slip',
    space.slip,
    'Shift slip',
    shift.slip,
  )
  await p.close()
}
async function phone() {
  const { p, shot, step, car, click, goto, report } = await ready(390, 844, true, true)
  await goto()
  assert.equal(await p.evaluate(() => window.gp.intro), 5.5)
  let c = await step((await p.evaluate(() => gp.gridTicks)) + 272)
  assert(c.v > 25)
  const connection = await p.context().newCDPSession(p)
  const look = [{ x: 231, y: 37, id: 3, force: 0.9 }]
  await connection.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: look })
  await step(0)
  assert(await p.evaluate(() => gp.world.rearView))
  await connection.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await step(0)
  assert(!(await p.evaluate(() => gp.world.rearView)))
  const ids = ['ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ArrowDown']
  const positions = {}
  for (const [id, k] of ids.entries()) {
    const rect = await p.locator('[data-key="' + k + '"]').boundingBox()
    positions[k] = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      id: id < 2 ? 1 : 2,
      force: 0.9,
    }
  }
  let down = []
  const send = (type, buttons) =>
    connection.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: buttons.map((k) => positions[k]),
    })
  const verify = async (keys) => {
    // Browsers may coalesce touch moves until the next display frame.
    await p
      .waitForFunction(
        (want) =>
          Array.from(document.querySelectorAll('.pads .held'), (b) => b.dataset.key)
            .sort()
            .join() === want,
        keys.slice().sort().join(),
        { timeout: 1200 },
      )
      .catch(async (err) => {
        console.error(
          'Expected',
          keys,
          'got',
          await p.locator('.pads .held').evaluateAll((bs) => bs.map((b) => b.dataset.key)),
        )
        throw err
      })
  }
  async function hold(...keys) {
    const isDown = (k, list) => list.some((key) => positions[key].id === positions[k].id)
    const released = down.filter((k) => !isDown(k, keys))
    const remaining = keys.filter((k) => isDown(k, down))
    if (released.length) await send('touchEnd', released)
    if (remaining.some((k) => !down.includes(k))) await send('touchMove', remaining)
    if (keys.length > remaining.length) await send('touchStart', keys)
    down = keys
    await verify(keys)
  }
  await hold('ArrowLeft', 'ShiftLeft')
  await hold('ArrowRight', 'ArrowDown')
  await hold('ArrowDown')
  const slowed = await step(80)
  assert(slowed.v < c.v - 6)
  await hold()
  await click('pause')
  await click('rematch')
  await restartLights(p, step)
  c = await car()
  let turn = 0,
    braking = false
  const shots = [580, 740, 802, 1123, 2500, 3000]
  while (!c.finish && c.ticks < 13000) {
    const k = pilot(c, t)
    const next = Math.abs(k.turn) > 0.42 ? Math.sign(k.turn) : 0
    if (next !== turn || k.brake !== braking) {
      // Two thumbs. A driver can't depend on pressing drift and brake
      // simultaneously while also steering.
      const buttons = next ? [next === 1 ? 'ArrowRight' : 'ArrowLeft'] : []
      if (k.brake) buttons.push('ArrowDown')
      else if (next) buttons.push('ShiftLeft')
      await hold(...buttons)
      braking = k.brake
      turn = next
    }
    c = await step(12)
    if (c.s > shots[0]) await shot('phone-' + shots.shift())
  }
  await hold()
  assert(c.finish)
  await step(55)
  const run = await report('touch')
  assert(run.boosts > 5 && run.finish < 81000 && run.hits < 2)
  await shot('touch-result')
  await p.close()
}
try {
  if (!process.argv[2] || process.argv[2] === 'keys') await keyboard()
  if (!process.argv[2] || process.argv[2] === 'phone') await phone()
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
