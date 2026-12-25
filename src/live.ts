import { socketURL } from './socket.ts'
import { digest } from './replay.ts'
import type { Race } from './replay.ts'
import { mix, clamp } from './calendar.ts'
import type { Ghost } from './car.ts'
import type { Car } from './drive.ts'
import { HZ, GRID_BACK, visibleOffset } from './drive.ts'
import { LIMIT, type Course } from './course.ts'
type Callbacks = {
  seat: (id: string, seat: 'a' | 'b') => void
  status: (count: number, ready: boolean[]) => void
  go: (leg: number) => void
  finish: (leg: number, r: Race) => void
  lost: (why: string) => void
}
type Frame = [number, number, number, number, number, number, number, number, number?]
type Position = { s: number; ms: number }
type Crossing = Position & { from?: Position }

// Retain first passages only. The leading car has already driven through
// the trailing car's position, even when they are braking or reversing.
// Use the same transmitted samples on both screens. Between packets the
// current position supplies a temporary endpoint for very close racing.
export class LiveTiming {
  private marks: [Crossing[], Crossing[]] = [[{ s: 0, ms: 0 }], [{ s: 0, ms: 0 }]]
  private previous: [Position, Position] = [this.marks[0][0], this.marks[1][0]]
  record(side: 0 | 1, s: number, ms: number) {
    const line = this.marks[side]
    const tail = line[line.length - 1]
    const prev = this.previous[side]
    if (ms <= prev.ms) return
    const point: Crossing = { s, ms }
    if (s > tail.s) {
      // After reversing, the previous packet and the last record are
      // different. Use the packet that actually bracketed the crossing.
      if (prev !== tail) point.from = prev
      line.push(point)
    }
    this.previous[side] = point
  }
  gap(own: number, rival: number, ms: number) {
    if (Math.abs(own - rival) < 0.002 || Math.max(own, rival) <= 0) return 0
    const behind = own < rival
    const side = behind ? 1 : 0
    const leader = this.marks[side]
    const at = Math.min(own, rival)
    if (at <= 0) return behind ? ms : -ms
    let lo = 0,
      hi = leader.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (leader[mid].s < at) lo = mid
      else hi = mid
    }
    const b = leader[hi] ?? { s: Math.max(own, rival), ms, from: this.previous[side] }
    const a = b.from ?? leader[lo]
    const then = mix(a.ms, b.ms, clamp((at - a.s) / (b.s - a.s)))
    return (behind ? 1 : -1) * Math.max(0, ms - then)
  }
}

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
    yawOffset: mix(a[8] ?? 0, b[8] ?? 0, progress),
    turn: mix(a[5], b[5], progress),
    dist: mix(a[6], b[6], progress) + dt * b[3],
  }
}
export class Room {
  socket?: WebSocket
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
  private timing = new LiveTiming()
  seat: 'a' | 'b' = 'a'
  constructor(id: string, payload: string, events: Callbacks) {
    this.connect(id, payload, events).catch(() => {
      if (!this.closed) {
        this.close()
        events.lost('Live server unavailable.')
      }
    })
  }
  private async connect(id: string, payload: string, events: Callbacks) {
    const url = await socketURL('/api/room', id)
    if (this.closed) return
    this.lastMessage = performance.now()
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
            this.timing = new LiveTiming()
            this.round = m.leg
            this.lastFrame = -Infinity
            this.launch = m.launch - this.clock
            this.gridDuration = (m.duration ?? 9300) / 1000
            events.go(m.leg)
            break
          case 'frame':
            if (m.leg === this.round && this.frames.length < 14000) {
              this.frames.push(m.f)
              this.timing.record(1, m.f[0], m.f[7])
            }
            break
          case 'finish':
            events.finish(m.leg, {
              ms: m.ms,
              keys: m.keys,
              ...(m.handling !== undefined ? { handling: m.handling } : {}),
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
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(m))
  }
  ready(leg: number) {
    this.send({ t: 'ready', leg })
  }
  frame(c: Car) {
    const now = performance.now()
    if (this.closed || !this.socket || now - this.lastFrame < 49 || this.socket.bufferedAmount > 10000)
      return
    this.lastFrame = now
    const f = [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, (c.ticks * 1000) / HZ, visibleOffset(c)].map(
      (x) => Math.round(x * 1000) / 1000,
    )
    this.timing.record(0, f[0], f[7])
    this.send({ t: 'frame', leg: this.round, f })
  }
  finish(r: Race) {
    this.send({
      t: 'finish',
      leg: this.round,
      ms: r.ms,
      keys: r.keys,
      reverse: r.reverse,
      handling: r.handling,
    })
  }
  opponent(c: Car, track: Course): { ghost: Ghost; gap: number } | undefined {
    const f = this.frames,
      b = f.at(-1)
    if (!b) return
    const a = f.at(-2) ?? b,
      ms = (c.ticks * 1000) / HZ
    if (ms - b[7] > 1400) return
    const ghost = remoteCar(a, b, ms, track)
    return { ghost, gap: this.timing.gap(c.s, ghost.s, ms) }
  }
  close() {
    this.closed = true
    clearInterval(this.timer)
    this.socket?.close()
  }
}
