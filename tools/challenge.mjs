import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { pilot, idle } from '../src/drive.ts'
import { Recorder, event, pack, unpack, Replay, battle, totals } from '../src/replay.ts'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export function drive(t, style = 0, fn, handling) {
  const rec = new Recorder(t, handling)
  while (!rec.car.finish && rec.car.ticks < 50000) {
    const c = rec.car,
      keys = pilot(c, t, typeof style === 'function' ? style(c) : style)
    rec.step(fn ? fn(c, keys) : keys)
  }
  return rec.save()
}
// Same car, course, input codec and physics as the game. Driver B loses
// 17 ticks on the lights and takes a wider approach. The two demo drivers
// choose different corners to slide. Keep the film on its original v5 physics.
export function photoFinish() {
  const y = demo(),
    t = course(y)
  const run = (line, delay, lift) =>
    drive(
      t,
      line,
      (c, input) => {
        if (c.ticks < delay) return idle()
        if (lift.some((i) => Math.abs(c.s - t.turns[i - 1].s) < 90)) input.drift = false
        return input
      },
      5,
    )
  const a = run(-2.42, 0, [5, 10, 17, 22]),
    b = run(1.81, 17, [21])
  return { ...event([y]), demo: true, a: [{ ...a, demo: true }], b: [{ ...b, demo: true }] }
}
if (process.argv[1]?.endsWith('/challenge.mjs')) {
  const both = photoFinish(),
    result = unpack(pack(both)),
    change = battle(result)
  assert.equal(totals(result).margin, -7)
  assert.equal(change.day, 'Dec 13')
  const data = pack({ ...result, b: [] })
  console.log(data.length, totals(result), change)
  writeFileSync('public/sundaze.gp', data)
  writeFileSync('public/sundaze-race.gp', pack(result))
  writeFileSync('public/sundaze.json', JSON.stringify(demo()))
}
