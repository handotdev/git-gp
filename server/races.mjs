import { invite } from './invite.mjs'
import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { course } from '../src/course.ts'
import {
  Authority,
  CHECK_LIGHTS,
  COMMIT_START,
  PROTOCOL,
  RACE_LIMIT,
  TICK_MS,
  REJOIN,
  raceYear,
  result,
  seats,
  signature,
} from '../src/race.ts'

const key = () => randomBytes(24).toString('base64url')
const token = /^[A-Za-z0-9_-]{32}$/
const second = 1000,
  minute = 60000
// Stop accepting starts early enough for the full countdown, four minutes
// of driving and the input buffer, even for repeated rematches.
const lifetime = 35 * minute
const lastStart = lifetime - (RACE_LIMIT * TICK_MS + 14 * second)
const both = () => [false, false]
const send = (s, m, volatile = false) => {
  if (s?.readyState !== WebSocket.OPEN) return
  if (s.bufferedAmount > 256 * 1024) return s.terminate()
  if (volatile && s.bufferedAmount > 12 * 1024) return
  s.send(JSON.stringify(m))
}
function reject(s, why) {
  send(s, { t: 'error', why })
  s.close(1008)
}
function all(r, m, volatile = false) {
  for (const s of r.clients) send(s, m, volatile)
}
function status(r, now) {
  all(r, {
    t: 'status',
    r: r.a.round,
    now,
    phase: r.phase,
    armed: r.lit.every(Boolean),
    connected: r.clients.map(Boolean),
    prepared: r.prepared,
    ready: r.ready,
    again: r.again,
    launch: r.launch,
    duration: r.duration,
    outcome: r.outcome,
  })
}
function snapshot(r, now, critical = false) {
  r.previous = r.a.match.tick
  all(r, r.a.frame(now), !critical)
}
function launch(r, now, rematch = false) {
  r.expires = r.created + lifetime
  r.phase = 'grid'
  r.lit = both()
  r.duration = randomInt(9230, 11041)
  // A rematch reuses the pinned track. Cut straight to the approach,
  // leaving the complete five-light sequence and random hold intact.
  r.launch = now + r.duration + 600 - (rematch ? 4600 : 0)
  r.previous = -1
  r.outcome = undefined
  r.again = both()
  if (rematch) r.a = new Authority(r.a.track, r.a.round + 1)
  status(r, now)
  snapshot(r, now, true)
}
function resetStart(r, now) {
  // Change the packet epoch, keeping both lanes. Only a completed
  // rematch offer swaps the cars, never an interrupted countdown.
  r.a = new Authority(r.a.track, r.a.round + 2)
  r.lit = both()
  r.prepared = both()
  r.duration = r.launch = 0
  r.ready = both()
  r.phase = 'lobby'
  r.expires = Math.min(r.created + lastStart, now + 15 * minute)
  status(r, now)
}

export function installRaces(server, options = {}) {
  const now = options.now ?? (() => performance.now())
  const pool = new Map(),
    rates = new Map()
  const bus = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16384 })
  const stats = { maxBehind: 0, maxQueue: 0, ticks: 0 }
  const grace = options.grace ?? REJOIN
  let timer,
    cadence = 0
  function schedule(ms) {
    if (cadence === ms) return
    cadence = ms
    clearInterval(timer)
    if (ms) timer = setInterval(pump, ms).unref()
  }
  function complete(r, outcome, time) {
    if (r.phase === 'result') return
    r.phase = 'result'
    r.outcome = outcome
    r.expires = Math.min(r.created + lastStart, time + 4 * minute)
    snapshot(r, time, true)
    status(r, time)
    if (options.trace) {
      options.trace({ v: PROTOCOL, track: r.data, r: r.a.round, inputs: r.tape, outcome })
      r.tape = []
    }
  }
  function close(r, reason, left) {
    if (!pool.delete(r.id)) return
    if (left !== undefined && r.phase === 'race') complete(r, result(r.a.match, 'left', left), now())
    for (const client of r.clients)
      if (client) {
        send(client, { t: 'error', why: reason })
        client.close(1000)
      }
  }
  function depart(r, seat) {
    if (r.phase !== 'race' || !r.a.match.cars[seat].finish) return close(r, 'left', seat)
    // The first driver has banked a finish. A departure must not turn
    // the other driver's lap into a DNF. Leave the ordinary finish clock
    // running, with no opportunity to join or rematch the empty seat.
    const client = r.clients[seat]
    r.clients[seat] = r.keys[seat] = r.missing[seat] = null
    r.retired = true
    client?.close(1000)
    status(r, now())
  }
  function pump() {
    const time = now()
    let driving = false
    for (const r of pool.values()) {
      if (time >= r.expires) {
        close(r, 'expired')
        continue
      }
      const missing = r.missing.findIndex((t, i) => {
        if (t === null) return false
        // A phone can suspend the host as soon as they copy the invite.
        // Keep an acknowledged link until its original lobby deadline.
        // Explicit Leave and the in-race grace period are unaffected.
        if (r.phase === 'lobby' && i === 0 && r.offered) return false
        return time - t > (r.phase === 'lobby' ? Math.max(grace, 45000) : grace)
      })
      if (missing >= 0) {
        depart(r, missing)
        continue
      }
      // A background tab or a blocked renderer may still have a healthy
      // socket. Neither seat can leave until both drew the full red grid.
      if (r.phase === 'grid' && time >= r.launch - COMMIT_START && !r.lit.every(Boolean)) {
        resetStart(r, time)
        continue
      }
      if (r.phase === 'grid' && time >= r.launch) {
        r.phase = 'race'
        status(r, time)
      }
      if (r.phase === 'grid' || r.phase === 'race') driving = true
      if (r.phase !== 'race') continue
      const to = r.a.target(time - r.launch)
      const start = r.a.match.tick
      if (to <= start) continue
      stats.maxBehind = Math.max(stats.maxBehind, to - start)
      const event = r.a.match.touch
      const first = r.a.firstFinish
      const outcome = r.a.advance(
        to,
        options.trace ? (value) => r.tape.push(value) : undefined,
        to > start + 1 ? () => snapshot(r, time, true) : undefined,
      )
      stats.ticks += r.a.match.tick - start
      if (outcome) {
        complete(r, outcome, time)
        if (r.retired) close(r, 'left')
      } else if (
        (event !== r.a.match.touch && r.a.match.touch.tick === r.a.match.tick) ||
        first !== r.a.firstFinish
      )
        snapshot(r, time, true)
      else if (r.a.match.tick - r.previous >= 5) snapshot(r, time)
    }
    for (const s of bus.clients) {
      if (time - s.heard > (s.joined ? 8500 : 6500)) s.terminate()
    }
    // The lobby and results need only a watchdog. Resume the physics
    // cadence during the countdown, well before the first moving tick.
    schedule(driving ? 8 : pool.size || bus.clients.size ? 250 : 0)
  }
  bus.on('connection', (s, ip) => {
    let r, seat
    let count = 0,
      since = now()
    s.heard = since
    s.on('error', () => s.terminate())
    if (!cadence) schedule(250)
    s.on('close', () => {
      if (!r || r.clients[seat] !== s || !pool.has(r.id)) return
      const time = now()
      r.clients[seat] = null
      r.missing[seat] = time
      r.prepared[seat] = r.ready[seat] = r.again[seat] = false
      if (r.phase === 'grid' && time < r.launch) resetStart(r, time)
      else status(r, time)
    })
    function enter(m, time) {
      if (m.v !== PROTOCOL) return reject(s, 'version')
      if (m.t === 'create') {
        const entry = rates.get(ip)
        if (pool.size >= (options.limit ?? 64) || (entry && entry.count >= 24 && time < entry.until))
          return reject(s, 'busy')
        if (!entry || time >= entry.until) {
          if (rates.size >= 1024) rates.delete(rates.keys().next().value)
          rates.set(ip, { count: 1, until: time + minute })
        } else entry.count++
        let track
        try {
          track = course(raceYear(m.date))
        } catch {
          return reject(s, 'calendar')
        }
        r = {
          id: invite(key()),
          keys: [key(), null],
          clients: [s, null],
          offered: false,
          missing: [null, null],
          created: time,
          expires: time + (options.lobby ?? 15 * minute),
          phase: 'lobby',
          lit: both(),
          duration: 0,
          launch: 0,
          previous: -1,
          prepared: both(),
          ready: both(),
          again: both(),
          tag: signature(track),
          data: m.date === null ? null : track.cal.data,
          a: new Authority(track, 0),
          tape: options.trace ? [] : null,
        }
        pool.set(r.id, r)
        seat = 0
      } else if (m.t === 'join') {
        if (typeof m.id !== 'string' || !token.test(m.id)) return reject(s, 'expired')
        const room = pool.get(m.id)
        if (!room || time >= room.expires) return reject(s, 'expired')
        if (m.ticket !== undefined) {
          if (typeof m.ticket !== 'string' || !token.test(m.ticket) || !room.keys.includes(m.ticket))
            return reject(s, 'seat')
          seat = room.keys.indexOf(m.ticket)
        } else {
          if (room.keys[1] !== null || room.phase !== 'lobby') return reject(s, 'full')
          seat = 1
          room.keys[1] = key()
        }
        r = room
        const former = r.clients[seat]
        r.clients[seat] = s
        r.missing[seat] = null
        if (former) reject(former, 'replaced')
        if (r.phase === 'grid' && time < r.launch) resetStart(r, time)
        // Refresh always replaces the old tab's vote and readiness.
        r.prepared[seat] = r.ready[seat] = r.again[seat] = false
      } else return reject(s, 'bad')
      s.joined = true
      send(s, {
        t: 'seat',
        id: r.id,
        ticket: r.keys[seat],
        seat,
        date: r.data,
        tag: r.tag,
        now: now(),
        r: r.a.round,
        seq: r.a.seq(seat),
      })
      status(r, now())
      if (r.phase !== 'lobby') send(s, r.a.frame(now()))
    }

    s.on('message', (bytes, binary) => {
      const time = now()
      if (s.readyState !== WebSocket.OPEN) return
      if (time - since >= second) {
        count = 0
        since = time
      }
      if (binary || ++count > 50 || (r && bytes.length > 1280)) return reject(s, 'bad')
      let m
      try {
        m = JSON.parse(bytes.toString())
      } catch {
        return reject(s, 'bad')
      }
      if (!m || typeof m.t !== 'string') return reject(s, 'bad')
      s.heard = time
      if (!r) return enter(m, time)
      if (!pool.has(r.id) || r.clients[seat] !== s) return
      if (time >= r.expires) return close(r, 'expired')
      if (seat === 0 && r.phase === 'lobby' && (m.t === 'ping' || m.t === 'prepared')) r.offered = true
      if (m.t === 'ping' && Number.isFinite(m.stamp))
        return send(s, { t: 'pong', stamp: m.stamp, now: time })
      if (m.t === 'leave') return depart(r, seat)
      if (m.r !== r.a.round) return
      switch (m.t) {
        case 'prepared':
        case 'ready': {
          if (m.tag !== r.tag) return reject(s, 'version')
          if (r.phase === 'grid' || (r.phase !== 'lobby' && m.t === 'ready')) return
          if (m.t === 'prepared') r.prepared[seat] = true
          if (m.t === 'ready' && r.prepared[seat] && r.phase === 'lobby') r.ready[seat] = true
          if (r.ready.every(Boolean) && r.clients.every(Boolean) && r.phase === 'lobby') {
            launch(r, time)
          } else status(r, time)
          break
        }
        case 'lit': {
          const remaining = r.launch - time
          if (
            r.phase !== 'grid' ||
            remaining > CHECK_LIGHTS + 300 ||
            remaining < COMMIT_START ||
            r.lit[seat]
          )
            return
          r.lit[seat] = true
          if (r.lit.every(Boolean)) status(r, time)
          break
        }
        case 'wait':
          r.ready[seat] = false
          r.again[seat] = false
          if (r.phase === 'grid' && time < r.launch) resetStart(r, time)
          else status(r, time)
          break
        case 'again':
          if (r.phase !== 'result' || !r.prepared[seat]) return
          r.again[seat] = true
          if (r.again.every(Boolean) && r.clients.every(Boolean)) {
            r.ready = [true, true]
            launch(r, time, true)
          } else status(r, time)
          break
        case 'i': {
          if (r.phase !== 'race' && r.phase !== 'grid') return
          const commands = r.a.accept(seat, m.commands, time - r.launch)
          if (!commands) return reject(s, 'bad')
          if (!commands.length) return
          stats.maxQueue = Math.max(stats.maxQueue, r.a.queue[seat].length)
          send(r.clients[1 - seat], { t: 'input', r: r.a.round, seat, commands }, true)
          break
        }
        default:
          reject(s, 'bad')
      }
    })
  })
  const upgrade = (req, sock, head) => {
    let allowed = false
    try {
      const origin = new URL(req.headers.origin)
      allowed = process.env.GP_ALLOWED_ORIGIN
        ? origin.origin === process.env.GP_ALLOWED_ORIGIN
        : origin.host === req.headers.host && ['http:', 'https:'].includes(origin.protocol)
    } catch {}
    if (req.url !== '/api/race' || !allowed || bus.clients.size >= 160) return sock.destroy()
    const ip = (process.env.GP_ALLOWED_ORIGIN && req.headers['x-real-ip']) || req.socket.remoteAddress
    bus.handleUpgrade(req, sock, head, (s) => bus.emit('connection', s, ip))
  }
  server.on('close', () => {
    schedule(0)
    for (const s of bus.clients) s.terminate()
    pool.clear()
    rates.clear()
    bus.close()
  })
  return { upgrade, pool, bus, stats, pump }
}
