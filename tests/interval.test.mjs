import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { idle } from '../src/drive.ts'
import { Prediction } from '../src/prediction.ts'
import { Authority, PassageTimes, TICK_MS } from '../src/race.ts'
import { code } from '../src/replay.ts'

const track = course(demo())
const gas = code({ ...idle(), gas: true })

test('compare the same station through braking, a stop and a recovery', () => {
  const path = new PassageTimes()
  for (const s of [1, 2, 2.6, 2.8, 2.8, 2.8, 3]) path.record(s)
  assert.equal(path.at(1.5), 1.5 * TICK_MS)
  assert.ok(Math.abs(path.at(2.7) - 3.5 * TICK_MS) < 1e-8)
  assert.equal(path.at(2.8), 6 * TICK_MS)
  assert.equal(path.at(4), undefined)
  path.record(1.6)
  path.record(1.8)
  assert.equal(path.at(1.5), 1.5 * TICK_MS)
  assert.ok(Math.abs(path.at(1.7) - 8.5 * TICK_MS) < 1e-8)
  assert.equal(path.at(-1), undefined)
  path.record(2)
  assert.equal(path.at(2, 82), 82)
})

test('a half-second stagger gives both seats opposite half-second gaps, even after refresh', () => {
  for (const first of [0, 1]) {
    const race = new Authority(track, 0)
    for (let n = 1; n <= 180; n++) {
      race.last[first] = [n, n, gas]
      if (n > 60) race.last[1 - first] = [n, n, gas]
      race.advance(n)
    }
    const frame = race.frame(9999)
    assert.equal(frame.gapMs, first ? 500 : -500)
    for (const seat of [0, 1]) {
      const view = new Prediction(track, seat, 0)
      view.receive(frame)
      view.drive(180 * TICK_MS, idle, 0)
      assert.equal(view.gapMs, first === seat ? -500 : 500)
      view.lead *= -1
      assert.equal(view.gapMs, undefined, 'a predicted pass must not show a stale sign')
      view.lead *= -1
      view.predicted.tick += 60
      assert.equal(view.gapMs, undefined, 'a stalled connection must clear the old time')
      view.predicted.tick -= 60
      view.receive({ ...frame, gapMs: undefined })
      assert.equal(view.gapMs, undefined, 'older rooms only provide distance')
      view.receive(frame)
      view.loseControl()
      assert.equal(view.gapMs, undefined)
    }
  }
})

test('the split changes sign as blue passes red under braking', () => {
  const race = new Authority(track, 0)
  const brake = code({ ...idle(), brake: true })
  const history = [[0], [0]]
  let ahead = 0,
    changes = 0
  for (let tick = 1; tick <= 300; tick++) {
    race.last[0] = [tick, tick, tick <= 120 || tick > 235 ? gas : brake]
    if (tick > 30) race.last[1] = [tick, tick, gas]
    race.advance(tick)
    const [red, blue] = race.match.cars
    history[0].push(red.s)
    history[1].push(blue.s)
    const leader = red.s > blue.s ? 0 : 1
    if (ahead !== leader) changes++
    ahead = leader
    // Compare the indexed clock with a direct scan of the leader's lap.
    const line = Math.min(red.s, blue.s)
    const path = history[leader]
    let i = tick
    while (path[i] > line) i--
    const fraction = (line - path[i]) / (path[i + 1] - path[i])
    const expected = Math.round((tick - i - fraction) * TICK_MS)
    assert.equal(race.frame(0).gapMs, leader ? expected : -expected)
  }
  assert.equal(changes, 1)
  assert.equal(ahead, 1)
})

test('finish uses the official times and a rematch has fresh timing', () => {
  const race = new Authority(track, 0)
  race.match.cars[0].finish = 80123
  race.match.cars[1].finish = 80138
  assert.equal(race.frame(0).gapMs, -15)
  const next = new Authority(track, 1)
  assert.equal(next.frame(0).gapMs, 0)
  next.match.cars[0].s = -2
  assert.equal(next.frame(0).gapMs, undefined)
})
