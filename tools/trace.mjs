// Run only on loopback with synthetic demo data. These private test tapes
// contain the actual applied control bytes, not either socket's submissions.
import http from 'node:http'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PROTOCOL, raceYear, signature, result } from '../src/race.ts'
import { grid, stepPair } from '../src/contact.ts'
import { course } from '../src/course.ts'
import { HANDLING } from '../src/drive.ts'
import { keys } from '../src/replay.ts'
import { installRaces } from '../server/races.mjs'
import { assets } from '../server/assets.mjs'

const folder = resolve(process.env.OUT || '.work/trace')
const file = folder + '/private-tape.json'
const road = course(raceYear(null))
const save = async (name, data) => writeFile(name, JSON.stringify(data, null, 2), { mode: 0o600 })
async function capture() {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const host = http.createServer((req, res) =>
    assets(req, res, new URL(req.url, 'http://127.0.0.1').pathname),
  )
  let tape
  const service = installRaces(host, {
    trace(t) {
      if (t.track === null && t.outcome.why === 'finish')
        tape = { ...t, handling: HANDLING, tag: signature(road) }
    },
  })
  host.on('upgrade', service.upgrade)
  host.listen(0, '127.0.0.1')
  await once(host, 'listening')
  try {
    const env = {
      ...process.env,
      GP_PROFILE: '',
      OUT: folder,
      GP_URL: 'http://127.0.0.1:' + host.address().port,
    }
    const moves = process.argv
      .slice(2)
      .filter((name) => ['quarter', 'rub', 'bridge', 'film'].includes(name))
    const child = spawn(process.execPath, ['tools/pair.mjs', ...moves], { stdio: 'inherit', env })
    const [code] = await once(child, 'exit')
    assert.equal(code, 0)
    assert(tape)
    await save(file, tape)
    await save(folder + '/load.json', service.stats)
  } finally {
    host.closeAllConnections()
    host.close()
  }
}
if (!process.argv.includes('replay')) await capture()
const tape = JSON.parse(await readFile(file, 'utf8'))
assert.equal(tape.tag, signature(road))
assert.equal(tape.v, PROTOCOL)
assert.equal(tape.handling, HANDLING)
const linked = grid(tape.r),
  free = grid(tape.r),
  impacts = [],
  samples = []
for (const packed of tape.inputs) {
  const commands = [keys(packed & 255), keys(packed >> 8)]
  stepPair(linked, road, commands)
  stepPair(free, road, commands, false)
  if (linked.touch?.tick === linked.tick) impacts.push(linked.touch.tick)
  if (![0, 12, 36, 60, 120].includes(linked.tick - impacts[0])) continue
  const delta = linked.cars.map((c, i) => {
    const f = free.cars[i]
    return Object.fromEntries(
      ['u', 's', 'v', 'side', 'spin', 'yawOffset'].map((k) => [k, +(c[k] - f[k]).toFixed(5)]),
    )
  })
  samples.push({ tick: linked.tick, delta })
}
const repeated = result(linked)
assert.deepEqual(repeated, tape.outcome)
assert(samples[2].delta.every((p) => Math.hypot(p.s, p.u) > 0.01))
const { sessions } = JSON.parse(await readFile(folder + '/summary.json', 'utf8'))
for (const s of sessions) {
  assert.deepEqual(s.outcomes[0], repeated)
  assert(s.impacts.some((i) => i.key === '0:' + impacts[0]))
}
const report = {
  protocol: tape.v,
  handling: tape.handling,
  ticks: linked.tick,
  impacts,
  samples,
  repeated,
  withoutContactAtSameTick: result(free).times,
  clientFirstHits: sessions.map((s) => s.impacts[0]),
}
await save(folder + '/reproduction.json', report)
console.log('Reproduced', repeated, 'first touch', impacts[0], '+300 ms trajectory deltas', samples[2])
