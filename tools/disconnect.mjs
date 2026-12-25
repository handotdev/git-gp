import { writeFile } from 'node:fs/promises'
import { network } from './pit-network.mjs'
import { drivers } from './two-drivers.mjs'
// Two independent browser contexts. Freeze only the simulation clock.
// The WebSocket, page navigation and both .gp files are real.
import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { unpack } from '../src/replay.ts'
const b = await browser()
const errors = []
async function seat(url = base) {
  const p = await b.newPage({ viewport: { width: 980, height: 620 } })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url)
  await p.waitForFunction(() => window.gp)
  await p.evaluate(async () => {
    await gp.assets
    gp.freeze()
  })
  return {
    p,
    close: () => p.close(),
    click: (a) =>
      p
        .locator('[data-do="' + a + '"]:visible')
        .last()
        .click(),
    answer: (dialog) => p.waitForFunction((d) => gp.dialog === d, dialog),
    launch: (n) => p.waitForFunction((n) => gp.leg === n && gp.view === 'race', n),
    play: (n = 13200, style = 0) => p.evaluate(([n, s]) => gp.advance(n, s), [n, style]),
    state: () =>
      p.evaluate(() => ({
        slot: gp.slot,
        view: gp.view,
        leg: gp.leg,
        ticks: gp.car.ticks,
        home: gp.cup.a[0]?.ms,
        b: gp.cup.b.length,
      })),
  }
}
async function create() {
  const a = await seat()
  await a.p.click('.home .toggle')
  await a.click('cup')
  await a.p.check('[value=live]')
  await a.click('demoCup')
  const link = await a.p.inputValue('#link')
  const challenger = await seat(link)
  await challenger.answer('room')
  await a.p.waitForFunction(() => document.querySelector('#presence')?.textContent.includes('Both drivers'))
  await a.click('ready')
  await challenger.click('ready')
  await Promise.all([a.launch(0), challenger.launch(0)])
  return { a, challenger, link }
}
async function reconnect() {
  const wire = await network(base, 'ordinary')
  const out = process.env.OUT || '.work/reconnect'
  const { a, c, opened, join, launch, both, close, screenshot, finished } = await drivers(b, {
    origin: wire.origin,
  })
  try {
    await join()
    await launch()
    await c.waitForFunction(() => gp.car.ticks > 385)
    const summaries = []
    for (const outage of [0, 2400]) {
      await c.evaluate(() => {
        window.meter = []
        const sample = () => {
          const f = gp.friend
          meter.push([
            performance.now(),
            gp.car.ticks,
            gp.car.s,
            gp.car.u,
            f.sim?.base?.tick ?? 0,
            f.warning,
          ])
          window.pollId = requestAnimationFrame(sample)
        }
        sample()
      })
      const start = Date.now()
      wire.interrupt(wire.clients.length - 1, outage, 105)
      await a.waitForFunction(() => gp.friend.warning.includes('Friend'))
      await screenshot(a, 'reconnecting-' + outage)
      await a.waitForFunction(() => gp.friend.state.connected.every(Boolean))
      await c.waitForFunction(
        () =>
          gp.friend.synced && !gp.friend.disconnected && gp.friend.sim.base && gp.friend.clock.synchronized,
      )
      await c.waitForTimeout(750)
      const measurements = await c.evaluate(() => {
        cancelAnimationFrame(pollId)
        return meter
      })
      const distance = measurements.slice(1).map((m, i) => m[2] - measurements[i][2])
      const info = {
        outage,
        elapsed: Date.now() - start,
        frames: measurements.length,
        worstBackward: Math.min(...distance),
        worstForward: Math.max(...distance),
        first: measurements[0][2],
        last: measurements.at(-1)[2],
      }
      console.log('Restoration', info)
      summaries.push(info)
      await writeFile(out + '/' + outage + '.json', JSON.stringify({ info, measurements }))
      assert.equal(await c.evaluate(() => gp.friend.panel.seat), 1)
      assert(await c.evaluate(() => gp.friend.sim.base.tick > 350 && gp.friend.running))
      await c.waitForTimeout(700)
    }
    const at = await c.evaluate(() => gp.car.ticks)
    await c.reload()
    await c.waitForFunction(() => window.gp?.friend?.running && gp.car.ticks > 300)
    assert.equal(await c.evaluate(() => gp.friend.panel.seat), 1)
    assert(await c.evaluate((k) => gp.car.ticks >= k, at))
    assert.deepEqual(opened[1], [1, 1, 1, 1])
    assert.deepEqual(await a.evaluate(() => scoreKeys()), [])
    await c.close()
    await a.waitForSelector('dialog[data-page=result]:has-text("Driver left")', { timeout: 24000 })
    assert.equal(finished[0].at(-1).why, 'left')
    assert.equal(await a.locator('dialog:has-text("DNF")').count(), 0)
    await a.waitForSelector('[data-pit=exit]:focus')
    await screenshot(a, 'departed')
    assert.equal(await a.locator('[data-pit=again]:visible').count(), 0)
    await a.click('[data-pit=exit]')
    await a.waitForSelector('.home')
    assert.deepEqual(await a.evaluate(() => scoreKeys()), [])
    assert(await a.evaluate(() => !gp.friend && location.hash === ''))
    assert(
      summaries.every((s) => s.worstBackward >= -1.5 && s.worstForward <= 4),
      'visible jump during restoration',
    )
    console.log(
      'Preserved the seat on two outages and refresh, awarded a departure after grace, wrote no PB',
    )
  } finally {
    await close()
    wire.close()
  }
}

// Drop the front car while both drivers hold W around the first bend.
// Only the offline seat can lose sight of the race. Blue keeps pushing.
async function pushed() {
  const out = process.env.OUT || '.work/two-drivers'
  const wire = await network(base, 'ordinary')
  const { a, c, join, launch, opened, close, screenshot } = await drivers(b, { origin: wire.origin })
  try {
    await join()
    await launch()
    await a.waitForFunction(() => gp.car.ticks >= 595)
    await a.evaluate(() => {
      window.samples = []
      const sample = () => {
        const s = gp.friend.sim
        samples.push([
          performance.now(),
          s.predicted.tick,
          s.own.s,
          s.own.u,
          s.predicted.cars[0].s,
          s.cover,
          s.coasting,
        ])
        window.lastFrame = requestAnimationFrame(sample)
      }
      sample()
    })
    await a.waitForFunction(() => gp.car.ticks >= 630)
    wire.interrupt(0, 2400, 105)
    await c.waitForFunction(() => gp.friend.warning.includes('Friend'))
    const from = await c.evaluate(() => gp.car.ticks)
    await a.waitForFunction(() => gp.friend.sim.cover === 1)
    const colour = await a.evaluate(() =>
      Array.from(document.querySelector('#hud').getContext('2d').getImageData(12, 12, 1, 1).data),
    )
    assert.deepEqual(colour, [9, 31, 29, 255])
    await Promise.all([screenshot(a, 'reserved'), screenshot(c, 'pursuit')])
    assert(await c.evaluate((t) => gp.car.ticks > t + 40 && !gp.friend.sim.cover, from))
    await a.waitForFunction(() => gp.friend.synced && !gp.friend.disconnected && !gp.friend.sim.cover)
    await a.waitForTimeout(750)
    const trace = await a.evaluate(() => {
      cancelAnimationFrame(lastFrame)
      return samples
    })
    const i = trace.findIndex((v, k) => k > 0 && trace[k - 1][6] && !v[6])
    assert(i > 0 && trace[i - 1][5] === 1 && trace[i][5] === 1)
    assert.deepEqual(opened[0], [0, 0])
    const unseen = trace[i][4] - trace[i - 1][2]
    const maxVisible = Math.max(
      ...trace
        .slice(1)
        .map((v, j) =>
          v[5] === 1 && trace[j][5] === 1 ? 0 : Math.hypot(v[2] - trace[j][2], v[3] - trace[j][3]),
        ),
    )
    const err = Math.abs(trace.at(-1)[2] - trace.at(-1)[4])
    const info = { unseen, maxVisible, err }
    await writeFile(out + '/push.json', JSON.stringify({ info, trace }), { mode: 0o600 })
    console.log('Pushed while offline', info)
    assert(maxVisible < 3 && err < 0.05)
    assert(await a.evaluate(() => gp.friend.running && gp.friend.panel.seat === 0))
    await screenshot(a, 'caught-up')
  } finally {
    await close()
    wire.close()
  }
}

// Real-clock check. Leave on purpose after the first finish, while
// the other driver's steering and timer must still be live.
async function leaveAtFinish() {
  const out = process.env.OUT || '.work/two-drivers'
  const { a, c, join, both, finished, close, screenshot } = await drivers(b)
  try {
    await join()
    await a.click('[data-pit=ready]')
    await both((p) => p.waitForSelector('.race-tools'))
    await a.keyboard.down('w')
    await c.waitForFunction(() => gp.car.ticks >= 960, {}, { timeout: 30000 })
    await c.keyboard.down('w')
    await a.waitForFunction(() => gp.friend.sim.own.finish > 0, null, { timeout: 150000 })
    await a.waitForTimeout(500)
    await screenshot(a, 'first-finish')
    await a.keyboard.press('Escape')
    await a.click('[data-pit=exit]')
    await a.waitForSelector('.home')
    await c.waitForFunction(() => gp.friend.state.phase === 'race' && !gp.friend.state.connected[0])
    await screenshot(c, 'still-racing')
    await c.waitForSelector('dialog[data-page=result]', { timeout: 45000 })
    const score = finished[1].at(-1)
    assert.equal(score.why, 'finish')
    assert(score.margin > 1000 && score.winner === 0 && score.times.every(Boolean))
    assert.equal(score.times[1] - score.times[0], score.margin)
    await c.waitForSelector('[data-pit=again]', { state: 'hidden' })
    await screenshot(c, 'both-times')
    await c.click('[data-pit=exit]')
    await c.waitForSelector('.home')
    assert.deepEqual(await both((p) => p.evaluate(() => scoreKeys())), [[], []])
    await writeFile(out + '/late.json', JSON.stringify(score))
    console.log('Finish preserved after the winner left', score)
  } finally {
    await close()
  }
}

try {
  if (process.argv.includes('push')) await pushed()
  else if (process.argv.includes('finish')) await leaveAtFinish()
  else if (process.argv.includes('friend')) await reconnect()
  else
    for (const stage of ['home', 'waiting', 'intermission', 'away']) {
      const { a, challenger, link } = await create()
      const [driver, rival] =
        stage === 'home' || stage === 'intermission' ? [a, challenger] : [challenger, a]
      if (stage === 'home') {
        // An oversubscribed room cannot hijack a seat or close the existing pair.
        const third = await seat(link)
        await third.p.waitForFunction(() => gp.view === 'ready' && !gp.room)
        assert.match(await third.p.innerText('#toast'), /full|unavailable/)
        await third.close()
        await driver.play(3340)
      } else if (stage === 'waiting') {
        await driver.play()
        await driver.answer('waiting')
      } else {
        await driver.play(13200, 1)
        await rival.play()
        await Promise.all([driver.answer('intermission'), rival.answer('intermission')])
        if (stage === 'away') {
          await Promise.all([driver.click('liveNext'), rival.click('liveNext')])
          await Promise.all([driver.launch(1), rival.launch(1)])
          await driver.play(4240)
        }
      }
      const before = await driver.state()
      await rival.close()
      await driver.p.waitForFunction(() => !gp.room)
      const after = await driver.state()
      assert.equal(after.slot, 'a')
      assert.equal(after.b, 0)
      assert.equal(after.leg, before.leg)
      assert.equal(after.ticks, before.ticks)
      if (stage === 'home' || stage === 'away') {
        assert.equal(after.view, 'race')
        await driver.play()
      } else assert.equal(after.view, 'podium')
      if (stage !== 'away') {
        await driver.click('next')
        await driver.play()
      }
      await driver.click('share')
      const result = unpack((await driver.p.inputValue('#link')).split('#gp=')[1])
      assert.equal(result.a.length, 2)
      assert.equal(result.b.length, 0)
      if (stage === 'away' || stage === 'intermission') assert.equal(result.a[0].ms, after.home)
      console.log(
        stage,
        after,
        result.a.map((r) => r.ms),
      )
      await driver.close()
      const retry = await seat(link)
      await retry.p.waitForFunction(() => gp.view === 'ready' && !gp.room)
      assert.match(await retry.p.innerText('#toast'), /expired|unavailable/)
      await retry.close()
    }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
