import { WebSocketServer, WebSocket } from 'ws'
import { randomBytes } from 'node:crypto'
// A room exists only while the host is connected. All durable race data
// lives in the peers' size-limited, versioned replay envelopes.
const send = (s, v) => {
  if (s?.readyState === WebSocket.OPEN && s.bufferedAmount < 200000) s.send(JSON.stringify(v))
}
export function installRooms(server) {
  const rooms = new Map(),
    bus = new WebSocketServer({
      noServer: true,
      maxPayload: 98500,
      perMessageDeflate: false,
      clientTracking: true,
    })
  server.on('upgrade', (req, sock, head) => {
    if (req.url?.split('?')[0] !== '/api/room') {
      sock.destroy()
      return
    }
    let same = false
    try {
      const url = new URL(req.headers.origin)
      same =
        (url.host === req.headers.host && ['https:', 'http:'].includes(url.protocol)) ||
        url.origin === process.env.GP_ALLOWED_ORIGIN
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
          const id = randomBytes(18).toString('hex')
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
          r.launch = now + 8000
          all({ t: 'go', leg: r.leg, launch: r.launch, now })
        }
        return
      }
      if (m.leg !== r.leg || !r.launch || r.finish[index]) return
      if (m.t === 'frame') {
        if (!Array.isArray(m.f) || m.f.length !== 8 || !m.f.every(Number.isFinite)) return reject()
        const [x, u, side, v, slip, turn, d, ms] = m.f
        if (!(
          x >= 0 &&
          x <= 8500 &&
          Math.abs(u) < 9 &&
          Math.abs(side) < 55 &&
          v >= 0 &&
          v < 90 &&
          Math.abs(slip) < 1.02 &&
          Math.abs(turn) < 1.02 &&
          d >= 0 &&
          d <= 53000 &&
          ms >= 0 &&
          ms <= 600000
        ))
          return reject()
        send(r.users[1 - index], { t: 'frame', leg: r.leg, f: m.f })
      } else if (m.t === 'finish') {
        if (
          !Number.isInteger(m.ms) ||
          m.ms < 42000 ||
          m.ms > 600000 ||
          typeof m.keys !== 'string' ||
          m.keys.length > 96000 ||
          !/^[a-zA-Z0-9_-]+$/.test(m.keys)
        )
          return reject()
        r.finish[index] = true
        send(r.users[1 - index], { t: 'finish', leg: r.leg, ms: m.ms, keys: m.keys })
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
