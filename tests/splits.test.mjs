import { test } from 'node:test'
import assert from 'node:assert/strict'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { Replay } from '../src/replay.ts'
import { idle } from '../src/drive.ts'
import { sectors } from '../src/splits.ts'
import { drive, photoFinish } from '../tools/challenge.mjs'

const sum = (a, key) => a.reduce((n, p) => n + p[key], 0)
test('monthly sectors preserve the seven millisecond finish, event counts and partial months', () => {
  const data = photoFinish()
  const t = course(data.tracks[0])
  const run = new Replay(t, data.b[0]),
    peer = new Replay(t, data.a[0])
  const { parts, at, swing } = sectors(run, peer)
  assert.equal(sum(parts, 'own'), 75322)
  assert.equal(sum(parts, 'peer'), 75329)
  assert.equal(sum(parts, 'delta'), -7)
  assert.equal(sum(parts, 'total'), t.cal.total)
  assert.equal(sum(parts, 'hits'), run.result.hits)
  assert.equal(sum(parts, 'boosts'), run.result.boosts)
  assert.equal(parts[0].label, 'Dec 2025')
  assert.equal(parts.at(-1).label, 'Dec 2026')
  assert(swing.delta > 0)
  assert.equal(at(t.length).ms, 75322)
  assert.equal(at(t.length).other, 75329)
  for (const p of parts) {
    assert.equal(t.dayAt(p.a).month, p.label.slice(0, 3))
    assert.equal(at(p.a).day.month, p.label.slice(0, 3))
    assert.equal(t.dayAt(p.b - 0.01).month, p.label.slice(0, 3))
  }
})

test('first passage keeps the lost time on a delayed start and a reset', () => {
  const t = course({ ...demo(), start: '2024-02-29' })
  const r = drive(t, 0.4, (c, input) => (c.ticks < 840 ? idle() : { ...input, reset: c.ticks === 2722 }))
  const run = new Replay(t, r)
  const { parts, at } = sectors(run)
  assert.equal(run.result.resets, 1)
  assert(parts[0].own > 7000)
  assert.equal(sum(parts, 'own'), r.ms)
  assert.equal(sum(parts, 'delta'), 0)
  assert.equal(at(-2).ms, 0)
  assert.equal(at(t.length * 3).ms, r.ms)
})
