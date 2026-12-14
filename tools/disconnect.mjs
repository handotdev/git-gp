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
try {
  for (const stage of ['home', 'waiting', 'intermission', 'away']) {
    const { a, challenger, link } = await create()
    const [driver, rival] = stage === 'home' || stage === 'intermission' ? [a, challenger] : [challenger, a]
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
