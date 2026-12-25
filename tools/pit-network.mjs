// Local measurement only. No credentialed services, production URLs or game
// instrumentation here. Delay ordered WebSocket traffic on the wire in both
// directions. HTTP serves the actual game and is intentionally unaffected.
import http from 'node:http'
import { once } from 'node:events'
import { WebSocket, WebSocketServer } from 'ws'

const cases = {
  clean: [0, 0],
  ordinary: [80, 15],
  difficult: [150, 30, 250],
  asymmetric: [150, 30, 250],
  skipped: [80, 15, 0, 4],
  late: [150, 30, 0, 0, 250],
}
const round = (n) => +n.toFixed(3)
export function stats(points) {
  const sorted = points.filter(Number.isFinite).sort((a, b) => a - b)
  const n = sorted.length
  if (!n) return { n: 0 }
  const q = (f) => round(sorted[Math.max(0, Math.ceil(n * f) - 1)])
  return { n, min: q(0), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1) }
}
function channel(params, dir, seat) {
  const [rtt, jitter, stall] = params
  let seed = (seat + 1) * 43 + (dir === 'up' ? 916 : 15)
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const q = [],
    delays = []
  let next,
    limit = 0,
    stalls = 0,
    peak = 0
  function flush() {
    next = undefined
    while (q.length) {
      const first = q[0],
        now = performance.now()
      if (now + 0.15 < first.to) {
        next = setTimeout(flush, Math.max(1, Math.round(first.to - now)))
        return
      }
      q.shift()
      delays.push(now - first.at)
      first.send()
    }
  }
  return {
    push(send, hold) {
      const at = performance.now()
      if (hold) stalls++
      limit = Math.max(
        limit,
        at +
          Math.max(0, rtt * 0.5 + jitter * (random() - 0.5)) +
          (typeof hold === 'number' ? hold : hold ? stall : 0),
      )
      q.push({ send, at, to: limit })
      peak = Math.max(peak, q.length)
      if (!next) flush()
    },
    close() {
      q.length = 0
      clearTimeout(next)
    },
    get report() {
      return { delay: stats(delays), stalls, peak }
    },
  }
}

export async function network(url, name) {
  const target = new URL(url)
  if (!['127.0.0.1', 'localhost'].includes(target.hostname) || target.protocol !== 'http:' || !cases[name])
    throw Error('Local game and a known latency profile required')
  const local = http.createServer((req, res) => {
    if (req.headers.host !== new URL(origin).host || !req.url.startsWith('/'))
      return res.writeHead(400).end()
    const request = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: target.host,
          ...(req.headers.origin && { origin: target.origin }),
        },
      },
      (r) => {
        res.writeHead(r.statusCode, r.headers)
        r.pipe(res)
      },
    )
    request.on('error', () => res.writeHead(502).end())
    req.pipe(request)
  })
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16384 })
  const clients = []
  let refuseUntil = 0,
    pauseFirstFrame = 0
  local.on('upgrade', (req, sock, head) => {
    if (performance.now() < refuseUntil) return sock.destroy()
    if (req.headers.origin !== origin || req.url !== '/api/race') return sock.destroy()
    sockets.handleUpgrade(req, sock, head, (client) => {
      const index = clients.length % 2
      const firstFrame = pauseFirstFrame
      pauseFirstFrame = 0
      const params = index === 0 && name === 'asymmetric' ? cases.clean : cases[name]
      const up = channel(params, 'up', index),
        down = channel(params, 'down', index)
      const pings = new Map(),
        latencies = [],
        racing = [],
        inputDelay = [],
        upTimes = []
      const metrics = { index, params, rx: 0, tx: 0, frames: 0, skipped: 0, drops: 0, sent: 0 }
      const server = new WebSocket(target.origin.replace('http:', 'ws:') + '/api/race', {
        origin: target.origin,
      })
      // Separate cold room setup and light synchronization from traffic
      // after the first moving snapshot actually reached this socket.
      let moving,
        nextUp = 220,
        nextDown = 446,
        hold = false,
        lastTouch,
        prevTick = 0
      const close = () => {
        for (const s of [server, client]) if (s.readyState < 2) s.close()
        up.close()
        down.close()
      }
      const deliver = (socket, bytes) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(bytes, { binary: false })
        else metrics.drops++
      }
      const beforeOpen = []
      server.on('open', () => {
        for (const b of beforeOpen) deliver(server, b)
        beforeOpen.length = 0
      })
      client.on('message', (bytes) => {
        const m = JSON.parse(bytes)
        metrics.tx += bytes.length
        const t = performance.now()
        if (m.t === 'ping') pings.set(m.stamp, t)
        if (m.t === 'i') {
          metrics.sent++
          upTimes.push(t)
        }
        const wait = hold
        hold = false
        up.push(() => {
          if (m.t === 'i') inputDelay.push(performance.now() - t)
          if (server.readyState === 0) beforeOpen.push(bytes)
          else deliver(server, bytes)
        }, wait)
      })
      server.on('message', (bytes) => {
        const m = JSON.parse(bytes)
        let wait = false
        if (m.t === 'frame') {
          metrics.frames++
          if (metrics.frames === 1 && firstFrame) wait = firstFrame
          if (m.tick < prevTick) {
            nextUp = 220
            nextDown = 446
            lastTouch = undefined
          }
          prevTick = m.tick
          // Window stalls hold subsequent messages in FIFO order, as on
          // TCP. Skips suppress only selected routine pose updates.
          if (params[2] && m.tick >= nextUp) {
            hold = true
            nextUp += 1140 + index * 137
          }
          if (params[2] && m.tick >= nextDown) {
            wait = true
            nextDown += 1439 - index * 93
          }
          const hit = m.touch?.tick
          // Block the first confirmed hit itself, keeping later packets in order.
          if (params[4] && hit && !lastTouch) wait = params[4]
          if (params[3] && m.tick > 0 && hit === lastTouch && metrics.frames % params[3] === 0) {
            metrics.skipped++
            return
          }
          lastTouch = hit
        }
        down.push(() => {
          if (!moving && m.t === 'frame' && m.tick > 0)
            moving = { start: performance.now(), rx: metrics.rx, tx: metrics.tx }
          metrics.rx += bytes.length
          if (m.t === 'pong' && pings.has(m.stamp)) {
            const stamp = pings.get(m.stamp)
            const elapsed = performance.now() - stamp
            latencies.push(elapsed)
            if (moving && stamp >= moving.start) racing.push(elapsed)
            pings.delete(m.stamp)
          }
          deliver(client, bytes)
        }, wait)
      })
      // End-of-stream follows queued reliable frames, including the
      // terminal status. A TCP close does not erase preceding data.
      server.on('close', () => down.push(close, false))
      client.on('close', close)
      server.on('error', close)
      client.on('error', close)
      clients.push({
        client,
        server,
        close,
        get report() {
          const maxRate = upTimes.reduce(
            (max, t, i) =>
              Math.max(max, upTimes.slice(Math.max(0, i - 60), i + 1).filter((p) => t - p < 1000).length),
            0,
          )
          return {
            ...metrics,
            up: up.report,
            down: down.report,
            roundTrip: stats(latencies),
            driving: moving && {
              ms: round(performance.now() - moving.start),
              rx: metrics.rx - moving.rx,
              tx: metrics.tx - moving.tx,
              rtt: stats(racing),
            },
            inputDelay: stats(inputDelay),
            maxRate,
          }
        },
      })
    })
  })
  local.listen(0, '127.0.0.1')
  await once(local, 'listening')
  const origin = 'http://127.0.0.1:' + local.address().port
  return {
    origin,
    clients,
    interrupt(client, ms = 0, lag = 0) {
      refuseUntil = performance.now() + ms
      pauseFirstFrame = lag
      clients[client].server.terminate()
    },
    close() {
      for (const p of clients) p.close()
      sockets.close()
      local.closeAllConnections()
      local.close()
    },
  }
}
