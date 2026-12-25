import { invite } from './invite.mjs'
import { WebSocketServer, WebSocket } from 'ws'
import { randomBytes, randomInt } from 'node:crypto'
// A room exists only while the host is connected. All durable race data
// lives in the peers' size-limited, versioned replay envelopes.
const send = (s, v) => {
  if (s?.readyState === WebSocket.OPEN && s.bufferedAmount < 200000) s.send(JSON.stringify(v))
}
// Speed is in metres per second. A hard slide can put nearly all of the
// velocity across the track. Both axes share the same 87 m/s car limit
// with a small transport margin. Finished runs are verified from inputs.
export function validFrame(f) {
  if (!Array.isArray(f) || (f.length !== 8 && f.length !== 9) || !f.every(Number.isFinite)) return false
  const [x, u, side, v, slip, turn, d, ms] = f
  return (
    x >= -36 &&
    x <= 8500 &&
    Math.abs(u) < 9 &&
    Math.abs(side) < 90 &&
    v >= -11.5 &&
    v < 90 &&
    Math.abs(slip) < 1.02 &&
    Math.abs(turn) < 1.02 &&
    d >= -6900 &&
    d <= 53000 &&
    ms >= 0 &&
    ms <= 600000 &&
    Math.abs(f[8] ?? 0) < 3
  )
}
export function installRooms(server, races) {
  const rooms = new Map(),
    bus = new WebSocketServer({
      noServer: true,
      maxPayload: 98500,
      perMessageDeflate: false,
      clientTracking: true,
    })
  server.on('upgrade', (req, sock, head) => {
    if (races && req.url === '/api/race') return races.upgrade(req, sock, head)
    if (req.url?.split('?')[0] !== '/api/room') {
      sock.destroy()
      return
    }
    let same = false
    try {
      const url = new URL(req.headers.origin)
      same = process.env.GP_ALLOWED_ORIGIN
        ? url.origin === process.env.GP_ALLOWED_ORIGIN
        : url.host === req.headers.host && ['https:', 'http:'].includes(url.protocol)
    } catch {}
    if (!same || bus.clients.size >= 512) {
      sock.destroy()
      return
    }
    bus.handleUpgrade(req, sock, head, (ws) => bus.emit('connection', ws, req))
  })
  bus.on('connection', (s) => {
    let r,
      index = -1,
      counter = 0,
      second = 0,
      last = Date.now()
    const reject = (why = 'This live room is unavailable.') => {
      send(s, { t: 'error', why })
      s.close(1008)
    }
    const watchdog = setInterval(() => {
      const now = Date.now()
      if (now - last > (r ? 20000 : 9500)) s.terminate()
      else if (r && now - r.created > 35 * 60 * 1000) reject('Room expired.')
    }, 6000)
    watchdog.unref()
    const all = (msg) => {
      if (r) for (const user of r.users) send(user, msg)
    }
    const status = () => all({ t: 'status', count: r.users.length, ready: r.ready, leg: r.leg })
    s.on('error', () => s.terminate())
    s.on('close', () => {
      clearInterval(watchdog)
      if (!r || !rooms.has(r.id)) return
      rooms.delete(r.id)
      const other = r.users[1 - index]
      if (other && r.leg < 2) {
        send(other, { t: 'left' })
        other.close()
      }
    })
    s.on('message', (bytes, binary) => {
      const now = Date.now()
      if (Math.floor(now / 1000) !== second) {
        second = Math.floor(now / 1000)
        counter = 0
      }
      if (binary || ++counter > 50) return reject()
      let m
      try {
        m = JSON.parse(bytes.toString())
      } catch {
        return reject()
      }
      if (!m || typeof m !== 'object') return reject()
      last = now
      if (m.t === 'ping' && Number.isFinite(m.stamp)) return send(s, { t: 'pong', stamp: m.stamp, now })
      if (!r) {
        if (m.t !== 'hello' || typeof m.tag !== 'string' || !/^[a-z0-9]{1,12}$/.test(m.tag)) return reject()
        if (m.id) {
          const found = rooms.get(m.id)
          if (!found || found.tag !== m.tag || found.users.length !== 1 || found.leg !== 0)
            return reject('Room is full, expired or on a different host.')
          r = found
          r.users.push(s)
          index = 1
        } else {
          const id = invite(randomBytes(18).toString('hex'))
          r = {
            users: [s],
            id,
            tag: m.tag,
            ready: [false, false],
            finish: [false, false],
            leg: 0,
            launch: 0,
            created: now,
          }
          rooms.set(id, r)
          index = 0
        }
        send(s, { t: 'seat', id: r.id, index, now })
        status()
        return
      }
      if (m.t === 'ready' && !r.launch && m.leg === r.leg && r.leg < 2) {
        r.ready[index] = true
        status()
        if (r.ready.every(Boolean)) {
          // Both drivers see the same unpredictable hold. Leave half a
          // second for delivery before the opening camera move.
          const duration = randomInt(9300, 11101)
          r.launch = now + duration + 500
          all({ t: 'go', leg: r.leg, launch: r.launch, duration, now })
        }
        return
      }
      if (m.leg !== r.leg || !r.launch || r.finish[index]) return
      if (m.t === 'frame') {
        if (!validFrame(m.f)) return reject()
        send(r.users[1 - index], { t: 'frame', leg: r.leg, f: m.f })
      } else if (m.t === 'finish') {
        if (
          !Number.isInteger(m.ms) ||
          m.ms < 42000 ||
          m.ms > 600000 ||
          (m.handling !== undefined && ![3, 4, 5, 6].includes(m.handling)) ||
          typeof m.keys !== 'string' ||
          m.keys.length > 96000 ||
          !/^[a-zA-Z0-9_-]+$/.test(m.keys)
        )
          return reject()
        r.finish[index] = true
        send(r.users[1 - index], {
          t: 'finish',
          leg: r.leg,
          ms: m.ms,
          keys: m.keys,
          reverse: m.reverse === true,
          handling: m.handling,
        })
        if (r.finish.every(Boolean)) {
          r.leg++
          r.ready = [false, false]
          r.finish = [false, false]
          r.launch = 0
          if (r.leg === 2) rooms.delete(r.id)
        }
      }
    })
  })
  return bus
}
