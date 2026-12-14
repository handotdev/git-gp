import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caption } from '../src/invite.ts'
import { demo } from '../src/calendar.ts'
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

test('a short invitation leads with the lap and avoids cross-platform mentions', () => {
  const github = { ...demo(), origin: 'github', handle: 'ykhli' }
  const lap = (track) => caption({ ...event([track]), a: [{ ms: 73522 }] })
  assert.equal(lap(github), '🏁 1:13.522 on ykhli’s GitHub track\n\nCan you beat it?')
  assert.equal(lap({ ...github, counts: Array(365).fill(0) }), lap(github))
  assert.equal(lap(demo()), '🏁 1:13.522 on City sprint\n\nCan you beat it?')
  assert.equal(lap({ ...github, origin: 'import' }), '🏁 1:13.522 on ykhli’s track\n\nCan you beat it?')
})

test('two-track invites distinguish a challenge, close finish and tie', () => {
  const cup = { ...event([demo(), demo(1)]), a: [{ ms: 68091 }, { ms: 70000 }] }
  assert.equal(caption(cup), '🏁 2:18.091 across City sprint & Harbour run\n\nCan you beat it?')
  cup.b = [{ ms: 68084 }, { ms: 70000 }]
  assert.equal(caption(cup), '🏁 City sprint & Harbour run\n2:18.091 vs 2:18.084\n\n7 ms apart')
  cup.b[0].ms += 7
  assert(caption(cup).endsWith('Dead heat'))
  cup.b[1].ms += 1730
  assert(caption(cup).endsWith('1.730 s apart'))
})
