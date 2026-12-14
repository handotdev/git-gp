import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caption } from '../src/invite.ts'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { event } from '../src/replay.ts'
test('challenge captions use the actual bridge, finish or combined outcome', () => {
  for (const y of [demo(), demo(2), { ...demo(), origin: 'github', counts: Array(365).fill(7) }]) {
    const t = course(y)
    const c = { ...event([y]), a: [{ ms: 68091 }] }
    const str = caption(c, t)
    assert.match(str, /1:08.091/)
    assert(!str.includes('@'))
    if (!t.cal.active) assert.match(str, /open water/)
    else if (t.crossings.length)
      assert.match(str, /37-day gap on the sundaze demo calendar turned into a 400 m suspension bridge/)
    else assert.match(str, /365 light arches/)
    c.tracks.push(demo(1))
    c.a.push({ ms: 70000 })
    assert.match(caption(c, t), /2:18.091/)
    c.b = [{ ms: 68084 }, { ms: 70000 }]
    assert.match(caption(c, t), /7 ms apart/)
  }
})
