import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caption } from '../src/invite.ts'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { event } from '../src/replay.ts'
import { fileStem } from '../src/labels.ts'

test('downloads use track names for built-in races and keep actual handles intact', () => {
  assert.deepEqual(
    [0, 1, 2].map((n) => fileStem(demo(n))),
    ['city-sprint', 'harbour-run', 'offshore'],
  )
  assert.equal(fileStem({ ...demo(), origin: 'github' }), 'sundaze')
  assert.equal(fileStem({ ...demo(), origin: 'import', handle: 'QuickLap' }), 'QuickLap')
})

test('challenge captions use the actual bridge, finish or combined outcome', () => {
  for (const y of [demo(), demo(2), { ...demo(), origin: 'github', counts: Array(365).fill(7) }]) {
    const t = course(y)
    const c = { ...event([y]), a: [{ ms: 68091 }] }
    const str = caption(c, t)
    assert.match(str, /1:08.091/)
    assert(!str.includes('@'))
    if (!t.cal.active) assert.match(str, /open water/)
    else if (t.crossings.length)
      assert.match(str, /37-day gap on the demo track turned into a 445 m suspension bridge/)
    else assert.match(str, /365 light arches/)
    c.tracks.push(demo(1))
    c.a.push({ ms: 70000 })
    assert.match(caption(c, t), /2:18.091/)
    c.b = [{ ms: 68084 }, { ms: 70000 }]
    assert.match(caption(c, t), /7 ms apart/)
  }
})
