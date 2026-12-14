import { digest } from './replay.ts'
import type { Race } from './replay.ts'
import { mix, clamp } from './calendar.ts'
import type { Ghost } from './car.ts'
import type { Car } from './drive.ts'
import { HZ, GRID_BACK } from './drive.ts'
import { LIMIT, type Course } from './course.ts'
type Callbacks = {
  seat: (id: string, seat: 'a' | 'b') => void
  status: (count: number, ready: boolean[]) => void
  go: (leg: number) => void
  finish: (leg: number, r: Race) => void
  lost: (why: string) => void
}
type Frame = [number, number, number, number, number, number, number, number]
// Predict only while waiting for the next packet. Resolve speed along
// the road as the driving model does. A sliding car should neither gain
// free distance nor appear on the far side of the outside barrier.
export function remoteCar(a: Frame, b: Frame, ms: number, track: Course): Ghost {
  const dt = clamp((ms - b[7]) / 1000, 0, 0.15)
  // A reset can move the car in either direction. Wheel travel remains
  // continuous on recovery. Even on an inside line the centreline cannot
  // advance this much farther than the tyres rolled.
  const recovery = Math.abs(b[0] - a[0]) > 1.25 * Math.abs(b[6] - a[6]) + 0.05
  const progress = a === b || recovery || b[7] <= a[7] ? 1 : clamp((ms - a[7]) / (b[7] - a[7]))
  const lateral = mix(a[1], b[1], progress) + dt * b[2]
  const speed =
    (Math.sign(b[3]) * Math.sqrt(Math.max(0, b[3] ** 2 - b[2] ** 2))) / (1 - b[1] * track.at(b[0]).k)
  return {
    s: clamp(mix(a[0], b[0], progress) + dt * speed, GRID_BACK, track.length),
    u: clamp(lateral, -LIMIT, LIMIT),
    side: mix(a[2], b[2], progress),
    v: mix(a[3], b[3], progress),
    slip: mix(a[4], b[4], progress),
    turn: mix(a[5], b[5], progress),
    dist: mix(a[6], b[6], progress) + dt * b[3],
  }
}
export class Room {
  socket: WebSocket
  timer = 0
  lastFrame = -Infinity
  clock = 0
  ping = Infinity
  launch = 0
  gridDuration = 0
  round = 0
  closed = false
  lastMessage = performance.now()
  frames: Frame[] = []
  seat: 'a' | 'b' = 'a'
  constructor(id: string, payload: string, events: Callbacks) {
    const url =
      import.meta.env.VITE_ROOM_URL ||
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/room'
    this.socket = new WebSocket(url)
    const ping = () => this.send({ t: 'ping', stamp: performance.now() })
    const failed = (why = 'Live connection lost.') => {
      if (this.closed) return
      this.close()
      events.lost(why)
    }
    this.timer = window.setInterval(() => {
      if (performance.now() - this.lastMessage > 12500) failed('The room stopped responding.')
      else ping()
    }, 4000)
    this.socket.onopen = () => {
      this.send({ t: 'hello', id, tag: digest(payload) })
      ping()
    }
    this.socket.onclose = () => failed()
    this.socket.onerror = () => failed('Live server unavailable.')
    this.socket.onmessage = (e) => {
      if (this.closed) return
      try {
        const m = JSON.parse(e.data)
        const now = performance.now()
        this.lastMessage = now
        switch (m.t) {
          case 'seat':
            if (!/^[0-9a-f]{36}$/.test(m.id)) throw Error()
            this.clock = m.now - now
            this.seat = m.index ? 'b' : 'a'
            events.seat(m.id, this.seat)
            break
          case 'status':
            events.status(m.count, m.ready)
            break
          case 'pong': {
            const rtt = now - m.stamp
            if (rtt < this.ping) {
              this.ping = rtt
              this.clock = m.now - (now + m.stamp) * 0.5
            }
            break
          }
          case 'go':
            this.frames = []
            this.round = m.leg
            this.lastFrame = -Infinity
            this.launch = m.launch - this.clock
            this.gridDuration = (m.duration ?? 9300) / 1000
            events.go(m.leg)
            break
          case 'frame':
            if (m.leg === this.round && this.frames.length < 14000) this.frames.push(m.f)
            break
          case 'finish':
            events.finish(m.leg, {
              ms: m.ms,
              keys: m.keys,
              ...(m.reverse === true ? { reverse: true } : {}),
            })
            break
          case 'left':
            failed('Your friend disconnected.')
            break
          case 'error':
            failed(m.why)
            break
        }
      } catch {
        failed('The live replay could not be verified.')
      }
    }
  }
  send(m: object) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(m))
  }
  ready(leg: number) {
    this.send({ t: 'ready', leg })
  }
  frame(c: Car) {
    const now = performance.now()
    if (this.closed || now - this.lastFrame < 49 || this.socket.bufferedAmount > 10000) return
    this.lastFrame = now
    const f = [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, (c.ticks * 1000) / HZ].map(
      (x) => Math.round(x * 1000) / 1000,
    )
    this.send({ t: 'frame', leg: this.round, f })
  }
  finish(r: Race) {
    this.send({ t: 'finish', leg: this.round, ms: r.ms, keys: r.keys, reverse: r.reverse })
  }
  opponent(c: Car, track: Course): { ghost: Ghost; gap: number } | undefined {
    const f = this.frames,
      b = f.at(-1)
    if (!b) return
    const a = f.at(-2) ?? b,
      ms = (c.ticks * 1000) / HZ
    if (ms - b[7] > 1400) return
    const ghost = remoteCar(a, b, ms, track)
    let gap = (1000 * (ghost.s - c.s)) / Math.max(12, ghost.v, c.v)
    if (c.s < b[0]) {
      let i = f.length - 1
      while (i > 0 && f[i][0] > c.s) i--
      if (i + 1 < f.length)
        gap =
          ms - mix(f[i][7], f[i + 1][7], clamp((c.s - f[i][0]) / Math.max(0.001, f[i + 1][0] - f[i][0])))
    }
    return { ghost, gap }
  }
  close() {
    this.closed = true
    clearInterval(this.timer)
    this.socket.close()
  }
}
