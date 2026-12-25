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
import { outline } from '../src/footprint.ts'
import { course, offset } from '../src/course.ts'
import { HANDLING, bodyYaw } from '../src/drive.ts'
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
      .filter((name) =>
        ['quarter', 'rub', 'bridge', 'film', 'thread', 'brush', 'photo', 'clear', 'road'].includes(name),
      )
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
// Measure the actual wing and tyre clearance independently of the
// collision routine. A separating axis alone is not a Euclidean distance.
function hull(c) {
  const p = road.at(c.s),
    center = offset(p, c.u)
  const angle = p.yaw + bodyYaw(c)
  const a = Math.cos(angle),
    b = Math.sin(angle)
  return outline.map(({ x, z }) => [center.x + a * x - b * z, center.z + b * x + a * z])
}
function nearest(a, b) {
  let min = Infinity
  for (const [x, z] of a)
    for (const [i, [px, pz]] of b.entries()) {
      const q = b[(i + 1) % b.length]
      const dx = q[0] - px,
        dz = q[1] - pz
      const k = Math.min(1, Math.max(0, ((x - px) * dx + (z - pz) * dz) / (dx * dx + dz * dz)))
      min = Math.min(min, Math.hypot(x - px - k * dx, z - pz - k * dz))
    }
  return min
}
const pass = { ticks: 0, closestMetres: Infinity, at: 0, deflected: false, behind: false, ahead: false }
const linked = grid(tape.r),
  free = grid(tape.r),
  impacts = [],
  samples = []
for (const packed of tape.inputs) {
  const commands = [keys(packed & 255), keys(packed >> 8)]
  stepPair(linked, road, commands)
  stepPair(free, road, commands, false)
  // Isolate the first overtake from later corners and the return pass.
  if (linked.tick <= 390) {
    const [a, b] = linked.cars
    const l = hull(a),
      r = hull(b)
    const d = Math.min(nearest(l, r), nearest(r, l))
    if (d < pass.closestMetres) {
      pass.closestMetres = d
      pass.at = linked.tick
    }
    pass.ticks++
    pass.ahead ||= a.s - b.s > 0.5
    pass.behind ||= b.s - a.s > 0.5
    pass.deflected ||= linked.cars.some(
      (c, i) =>
        c.s !== free.cars[i].s ||
        c.u !== free.cars[i].u ||
        c.v !== free.cars[i].v ||
        c.side !== free.cars[i].side,
    )
  }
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
if (samples[2]) assert(samples[2].delta.every((p) => Math.hypot(p.s, p.u) > 0.00001))
if (!impacts.length && !pass.deflected) assert.deepEqual(linked.cars, free.cars)
const { sessions } = JSON.parse(await readFile(folder + '/summary.json', 'utf8'))
for (const s of sessions) {
  assert.deepEqual(s.outcomes[0], repeated)
  assert.deepEqual(
    s.impacts.map((i) => i.key),
    impacts.map((t) => '0:' + t),
  )
}
const report = {
  protocol: tape.v,
  handling: tape.handling,
  ticks: linked.tick,
  pass,
  impacts,
  samples,
  repeated,
  withoutContactAtSameTick: result(free).times,
  clientFirstHits: sessions.map((s) => s.impacts[0]),
}
await save(folder + '/reproduction.json', report)
console.log('Opening pass', pass)
console.log('Reproduced', repeated, 'first touch', impacts[0], '+300 ms trajectory deltas', samples[2])
