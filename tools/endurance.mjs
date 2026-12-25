// A single local Node process drives both ends of multiple WebSockets for
// an extended wall-clock run. Memory includes the clients. No browser
// shortcuts, test clock or deployment endpoints.
import http from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { setTimeout as sleep } from 'node:timers/promises'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { installRaces } from '../server/races.mjs'
import { CHECK_LIGHTS, PROTOCOL, TICK_MS, HEADROOM } from '../src/race.ts'
import { stats } from './pit-network.mjs'

const rooms = Number(process.env.ROOMS || 6)
const seconds = Number(process.env.DURATION || 600)
const out = process.env.OUT || '.work/endurance'
await mkdir(out, { recursive: true })
const host = http.createServer()
const service = installRaces(host)
host.on('upgrade', service.upgrade)
host.listen(0, '127.0.0.1')
await once(host, 'listening')
const domain = '127.0.0.1:' + host.address().port
const open = [],
  faults = [],
  rounds = [],
  intervals = [],
  drift = new Map()
// A histogram keeps the test's own memory flat across millions of ticks.
function driftSummary() {
  const entries = [...drift].sort(([a], [b]) => a - b)
  const n = entries.reduce((sum, [, count]) => sum + count, 0)
  const get = (q) => {
    let k = Math.ceil(n * q)
    for (const [value, count] of entries) if ((k -= count) <= 0) return value
  }
  return { n, min: get(0), p50: get(0.5), p95: get(0.95), p99: get(0.99), max: get(1) }
}
const start = performance.now()
let totalBytes = 0,
  totalFrames = 0,
  timer,
  peakBuffer = 0,
  peakRoomQueue = 0,
  stopping = false
async function car(i, seat, other) {
  const s = new WebSocket('ws://' + domain + '/api/race', { origin: 'http://' + domain })
  await once(s, 'open')
  const p = {
    s,
    seat,
    i,
    tick: 0,
    seq: 0,
    next: 0,
    seqTick: 0,
    ping: 0,
    round: -1,
    active: false,
    outcomes: [],
  }
  open.push(p)
  p.send = (m) => s.send(JSON.stringify(m))
  s.on('message', (bytes) => {
    totalBytes += bytes.length
    const m = JSON.parse(bytes)
    if (m.t === 'seat') {
      p.id = m.id
      if (seat !== m.seat) faults.push('wrong seat')
      for (const t of ['prepared', 'ready']) p.send({ t, tag: m.tag, r: m.r })
    } else if (m.t === 'status') {
      p.launch = m.launch
      p.active = m.phase === 'race' || m.phase === 'grid'
      if (p.round !== m.r) {
        p.round = m.r
        p.seq = p.tick = p.next = 0
      }
      if (!stopping && m.outcome && !p.outcomes[m.r]) {
        p.outcomes.push(m.outcome)
        if (!stopping) p.send({ t: 'again', r: m.r })
      }
    } else if (m.t === 'frame') {
      if (p.tick > m.tick) faults.push('rewind')
      totalFrames++
      p.tick = m.tick
    } else if (m.t === 'error' && !stopping) faults.push(m.why)
  })
  s.on('close', () => {
    if (!stopping) faults.push('disconnect')
  })
  s.on('error', () => faults.push('transport'))
  p.send(other ? { t: 'join', v: PROTOCOL, id: other.id } : { t: 'create', v: PROTOCOL, date: null })
  for (let j = 0; j < 160 && !p.id; j++) await sleep(20)
  assert(p.id)
  return p
}
function sample() {
  let queue = 0,
    buffered = 0
  for (const r of service.pool.values()) {
    if (r.phase === 'race') {
      const late = Math.floor((performance.now() - r.launch - HEADROOM) / TICK_MS) - r.a.match.tick
      const ticks = Math.max(0, late)
      drift.set(ticks, (drift.get(ticks) ?? 0) + 1)
    }
    for (const p of r.clients) buffered += p?.bufferedAmount || 0
    for (const q of r.a.queue) queue = Math.max(queue, q.length)
  }
  peakBuffer = Math.max(peakBuffer, buffered)
  peakRoomQueue = Math.max(peakRoomQueue, queue)
}
function report() {
  const seconds = Math.round((performance.now() - start) / 1000)
  const { rss, heapUsed, external } = process.memoryUsage()
  intervals.push({
    seconds,
    rss,
    heapUsed,
    external,
    frames: totalFrames,
    rooms: service.pool.size,
    queue: peakRoomQueue,
    ticks: service.stats.ticks,
  })
  if (seconds % 60 < 5)
    console.log(
      'Elapsed',
      seconds,
      's, rooms',
      service.pool.size,
      'frames',
      totalFrames,
      'heap MiB',
      Math.round(heapUsed / 1048576),
      'max backlog',
      service.stats.maxBehind,
    )
}
try {
  for (let i = 0; i < rooms; i++) {
    const a = await car(i, 0)
    const b = await car(i, 1, a)
    assert(a.id === b.id)
    rounds.push([a, b])
  }
  assert.equal(new Set(rounds.map(([p]) => p.id)).size, rooms)
  timer = setInterval(() => {
    const now = performance.now()
    for (const p of open) {
      if (p.s.readyState !== 1) continue
      if (p.ping < now) {
        p.send({ t: 'ping', stamp: now })
        p.ping = now + 950
      }
      if (!p.active || now < p.next) continue
      if (now - p.launch >= -CHECK_LIGHTS && p.lit !== p.round) {
        p.send({ t: 'lit', r: p.round })
        p.lit = p.round
      }
      const t = Math.max(1, Math.floor((now - p.launch) / TICK_MS) + 1)
      const dir = p.seat === p.round % 2 ? 1 : -1
      const offset = (t + p.i * 11) % 490
      const steer = offset >= 160 && offset < 226 ? 7 * dir : offset >= 226 && offset < 254 ? -7 * dir : 0
      const keys = 23 + steer + (offset > 160 && offset < 226 && p.i % 2 === 1 ? 64 : 0)
      p.send({ t: 'i', r: p.round, commands: [[++p.seq, t, keys]] })
      p.next = now + (steer ? 28 : 79)
    }
    sample()
  }, 14)
  for (let elapsed = 0; elapsed < seconds; elapsed += 5) {
    if (faults.length) break
    report()
    await sleep(Math.min(5000, seconds * 1000 - (performance.now() - start)))
  }
  report()
  stopping = true
  clearInterval(timer)
  for (const [a, b] of rounds) {
    assert.deepEqual(a.outcomes, b.outcomes)
    assert(a.outcomes.every((r) => r.times.every(Boolean)))
    assert(a.outcomes.length >= Math.floor(seconds / 145))
    if (a.s.readyState === 1) a.send({ t: 'leave' })
  }
  await sleep(250)
  const summary = {
    rooms,
    seconds,
    frames: totalFrames,
    rxBytes: totalBytes,
    live: service.pool.size,
    open: service.bus.clients.size,
    peakBuffer,
    peakRoomQueue,
    driftTicks: driftSummary(),
    simulation: service.stats,
    heap: stats(intervals.map((s) => s.heapUsed)),
    completed: rounds.map(([p]) => p.outcomes.length),
    faults,
  }
  console.log(summary)
  await writeFile(
    out + '/report.json',
    JSON.stringify(
      { summary, intervals, drift: Object.fromEntries(drift), outcomes: rounds.map(([p]) => p.outcomes) },
      null,
      2,
    ),
  )
  assert(!faults.length && !service.pool.size && !service.bus.clients.size)
} finally {
  stopping = true
  clearInterval(timer)
  for (const p of open) p.s.terminate()
  host.close()
}
