// Real-clock socket drive through the same endpoint the two browser clients
// use. Independent schedules exercise contact, reverse and a clean release.
import { WebSocket } from 'ws'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { CHECK_LIGHTS, PROTOCOL, raceYear, signature, TICK_MS, unpackMatch } from '../src/race.ts'
import { course } from '../src/course.ts'
import { code } from '../src/replay.ts'
import { idle } from '../src/drive.ts'
import { penetration } from '../src/contact.ts'
const base = process.env.GP_URL || 'http://127.0.0.1:4267'
const endpoint = process.env.GP_WSS || base.replace(/^http/, 'ws') + '/api/race'
const peers = []
const start = performance.now()
const pending = []
const rounds = Number(process.argv[2] || 1)
let touch = 0
async function seat(other) {
  const socket = new WebSocket(endpoint, { origin: base })
  await once(socket, 'open')
  const p = {
    socket,
    seq: 0,
    round: -1,
    sync: Infinity,
    frames: 0,
    latency: [],
    bytes: 0,
    lastSent: -Infinity,
    inputs: 0,
    results: [],
    contacts: new Set(),
  }
  peers.push(p)
  p.send = (message) => socket.send(JSON.stringify(message))
  socket.on('message', (data) => {
    const m = JSON.parse(data)
    p.bytes += data.byteLength
    if (m.t === 'seat') {
      p.id = m.id
      p.tag = signature((p.track = course(raceYear(m.date))))
      assert.equal(p.tag, m.tag)
      assert.equal(m.seat, peers.indexOf(p))
      p.send({ t: 'prepared', r: m.r, tag: p.tag })
      p.send({ t: 'ready', r: m.r, tag: p.tag })
      p.send({ t: 'ping', stamp: performance.now() })
    }
    if (m.t === 'error' && m.why !== 'left') throw Error(m.why)
    if (m.t === 'pong') {
      const now = performance.now(),
        rtt = now - m.stamp
      p.latency.push(rtt)
      if (rtt < p.sync) {
        p.sync = rtt
        p.offset = m.now - (m.stamp + now) / 2
      }
    }
    if (m.t === 'status') {
      p.phase = m.phase
      if (m.r !== p.round) {
        p.round = m.r
        p.seq = 0
        p.last = -1
      }
      p.launch = m.launch
      if (m.outcome && !p.results[m.r]) {
        p.results.push(m.outcome)
        console.log(
          'Seat',
          peers.indexOf(p),
          'at',
          ((performance.now() - start) / 1000).toFixed(2),
          m.outcome,
        )
        if (m.r + 1 < rounds) p.send({ t: 'again', r: m.r })
      }
    }
    if (m.t === 'frame') {
      const sim = unpackMatch(m)
      const [a, b] = sim.cars
      if (!a.finish && !b.finish) assert(penetration(p.track, a, b) < 0.001)
      if (sim.touch && !p.contacts.has(m.r + '-' + sim.touch.tick)) {
        p.contacts.add(m.r + '-' + sim.touch.tick)
        if (!touch++) console.log('Impact tick', sim.touch.tick, 'load', sim.touch.strength.toFixed(3))
      }
      p.frames++
    }
  })
  p.send(other ? { v: PROTOCOL, t: 'join', id: other.id } : { v: PROTOCOL, t: 'create', date: null })
  for (let i = 0; i < 300 && !p.id; i++) await sleep(12)
  assert(p.id)
  const index = peers.indexOf(p)
  pending.push(
    setInterval(() => {
      if (socket.readyState !== 1 || !p.launch || p.offset === undefined || p.phase === 'result') return
      const now = performance.now(),
        ms = now + p.offset - p.launch
      if (ms >= -CHECK_LIGHTS && p.lit !== p.round) {
        p.send({ t: 'lit', r: p.round })
        p.lit = p.round
      }
      const tick = Math.max(1, Math.floor(ms / TICK_MS) + 1)
      const dir = (index === 0 ? 1 : -1) * (p.round % 2 ? -1 : 1)
      const input = { ...idle(), gas: true }
      if (ms > 1190 && ms < 1690) input.turn = dir
      else if (ms >= 1690 && ms < 1920) input.turn = -dir
      if (index === 1 && ms > 3610 && ms < 3980) {
        input.gas = false
        input.brake = true
      }
      if (code(input) === p.last && now - p.lastSent < 88) return
      p.last = code(input)
      p.lastSent = now
      p.send({ t: 'i', r: p.round, commands: [[++p.seq, tick, p.last]] })
      p.inputs++
    }, 25),
  )
  pending.push(
    setInterval(() => {
      if (socket.readyState === 1) p.send({ t: 'ping', stamp: performance.now() })
    }, 1000),
  )
  return p
}
try {
  const a = await seat(),
    b = await seat(a)
  console.log('Two seats', a.id === b.id, 'same geometry', a.tag === b.tag)
  while (peers.some((p) => p.results.length < rounds)) {
    if (performance.now() - start > rounds * 170000) throw Error('Timed out')
    await sleep(250)
  }
  assert.deepEqual(a.results, b.results)
  assert(a.results.every((r) => r.why === 'finish' && r.times.every(Boolean)))
  assert(a.contacts.size > 0)
  assert.deepEqual(a.contacts, b.contacts)
  for (const p of peers)
    console.log({
      frames: p.frames,
      bytes: p.bytes,
      inputs: p.inputs,
      contacts: p.contacts.size,
      minRtt: p.sync,
    })
} finally {
  for (const t of pending) clearInterval(t)
  for (const p of peers) {
    if (p.socket.readyState === 1) p.send({ t: 'leave' })
    p.socket.close()
  }
}
