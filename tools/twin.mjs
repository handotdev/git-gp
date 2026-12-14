// Run a qualifying session on an arbitrary frozen year. Select two
// completed demo drives close at the bridge and at the timing beam.
// Every candidate uses the exact same car. No retiming or positional edits.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { course } from '../src/course.ts'
import { year, importYear } from '../src/calendar.ts'
import { drive } from './challenge.mjs'
import { pack, unpack, Replay, event, totals, battle } from '../src/replay.ts'
import { editPlan } from '../src/highlights.ts'
import { idle } from '../src/drive.ts'
import assert from 'node:assert/strict'

const path = process.argv[2] || 'public/sundaze.json'
const input = JSON.parse(await readFile(path, 'utf8'))
const frozen = process.env.PUBLIC_SNAPSHOT === '1' ? year(input) : importYear(input)
const t = course(frozen)
const out = process.env.OUT || '.work/qualifying'
await mkdir(out, { recursive: true })
const bay = t.crossings.find((x) => x.s > t.length * 0.16 && x.s < t.length * 0.85)
const x = bay?.s ?? t.length * 0.51
const runs = []
for (const side of [-1, 1]) {
  for (let i = 0; i < 40; i++) {
    const style = side * (1.47 + 0.039 * i)
    const delay = (13 * i + 3 * (side + 1)) % 21
    const tape = {
      ...drive(t, style, (c, key) => {
        if (c.ticks < delay) return idle()
        if (i % 4 === 2 && Math.abs(c.s - x + 195) < 120) key.drift = false
        if (i % 5 === 1 && Math.abs(c.s - t.length * 0.79) < 102) key.drift = false
        return key
      }),
      demo: true,
    }
    const run = new Replay(t, tape)
    if (!run.result.hits) {
      runs.push({
        style,
        delay,
        side,
        tape,
        finish: tape.ms,
        approach: run.timeAt(x - 220),
        cross: run.timeAt(x + 120),
        last: run.timeAt(t.length - 175),
      })
    }
  }
}
let pair
for (const a of runs)
  for (const b of runs) {
    const margin = a.finish - b.finish
    if (a.side === b.side || margin < 1 || margin >= 100) continue
    const before = b.approach - a.approach,
      after = b.cross - a.cross,
      near = b.last - a.last
    const score =
      Math.abs(margin - 7) * 4 +
      Math.abs(before - 58) * 0.158 +
      Math.abs(after + 23) * 0.279 +
      (before > 0 && after < 0 ? -40 : 0) +
      (near > 0 && near < 40 ? -13 : 0) -
      Math.abs(a.style - b.style) * 2
    if (!pair || score < pair.score) pair = { a, b, score }
  }
if (!pair) throw Error('No clean close pair in this session.')
const { a, b } = pair
const cup = { ...event([frozen]), demo: true, a: [a.tape], b: [b.tape] }
const output = pack(cup),
  read = unpack(output)
assert.deepEqual(cup, read)
const plan = editPlan(new Replay(t, b.tape), new Replay(t, a.tape))
console.log(runs.length, 'clean runs', totals(cup), battle(cup))
console.log('A and B lines', a.style, b.style, 'start ticks', a.delay, b.delay)
console.log(
  'Differences before / after the bay',
  Math.round(b.approach - a.approach),
  Math.round(b.cross - a.cross),
  'ms',
)
console.log('Bridge', plan.bay?.length, 'days. Approach', plan.pass, 's. Camera', plan.flyby, 's.')
await writeFile(out + '/film.gp', output)
await writeFile(out + '/challenge.gp', pack({ ...cup, a: cup.b, b: [] }))
