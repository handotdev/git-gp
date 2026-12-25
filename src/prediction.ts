import { clamp, mix, smooth } from './calendar.ts'
import { grid, type Match, type Seat, type Two, type Touch } from './contact.ts'
import { type Course } from './course.ts'
import { type Car, type Input } from './drive.ts'
import { code } from './replay.ts'
import {
  fresh,
  NEUTRAL,
  RACE_LIMIT,
  seats,
  simulate,
  TICK_MS,
  unpackMatch,
  type Command,
  type Frame,
  type Patch,
} from './race.ts'

// Both dates in this estimator are monotonic. The small low-RTT window
// rejects asymmetric queueing, without keeping a stale early estimate for
// the lifetime of the page. Never step the race clock backwards.
export class RaceClock {
  private samples: { rtt: number; offset: number }[] = []
  private goal = 0
  private offset = 0
  private previous = -Infinity
  rtt = 0
  jitter = 0
  reset(server: number, local: number) {
    this.samples = []
    this.previous = -Infinity
    this.offset = this.goal = server - local
  }
  pong(sent: number, received: number, server: number) {
    const rtt = received - sent
    if (rtt < 0 || rtt > 2000) return
    this.jitter = mix(this.jitter, this.rtt ? Math.abs(this.rtt - rtt) : 0, 0.2)
    this.rtt = this.rtt ? mix(this.rtt, rtt, 0.24) : rtt
    this.samples.push({ rtt, offset: server - (received + sent) / 2 })
    if (this.samples.length > 16) this.samples.shift()
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3)
    this.goal = best.reduce((total, s) => total + s.offset, 0) / best.length
    if (this.samples.length <= 4) this.offset = this.goal
  }
  time(local: number) {
    this.offset += clamp(this.goal - this.offset, -0.45, 0.45)
    return (this.previous = Math.max(this.previous, local + this.offset))
  }
  get synchronized() {
    return this.samples.length >= 3
  }
}

type Offset = { s: number; u: number }
const zero = () => ({ s: 0, u: 0 })
const distance = (a: Car, b: Car) => Math.hypot(a.s - b.s, a.u - b.u)
export type Strike = Touch & { age: number; pan: number; power: number; speed: number }
export type Correction = {
  tick: number
  base: number
  own: number
  rival: number
  contact: boolean
  age: number
}
export class Prediction {
  seat: Seat
  other: Seat
  round: number
  track: Course
  predicted: Match
  cars: Two<Car>
  base?: Frame
  private revision = false
  private commands: Two<Command[]> = [[], []]
  private outgoing: Command[] = []
  private seq = 0
  private previous = NEUTRAL
  private sampled = -Infinity
  private lastSend = -Infinity
  private smoothing: Two<Offset> = [zero(), zero()]
  private displayAt = 0
  private trail: Car[] = []
  recent: Car[] = []
  correction?: Correction
  private knock = -100
  strike?: Strike
  // A short history of predicted rival poses, in simulation ticks. Use
  // it only well clear of contact. At fighting distance both visible cars
  // are sampled from exactly the same tick as both collision footprints.
  buffer = 0
  constructor(track: Course, seat: Seat, round: number, previousSeq = 0) {
    this.track = track
    this.seat = seat
    this.other = seat === 0 ? 1 : 0
    this.round = round
    this.seq = previousSeq
    this.predicted = grid(round)
    this.cars = this.predicted.cars
  }
  get own() {
    return this.cars[this.seat]
  }
  get rival() {
    return this.cars[this.other]
  }
  receive(m: Frame | Patch) {
    if (m.r !== this.round) return
    if (m.t === 'input') {
      const commands = this.commands[m.seat]
      for (const c of m.commands)
        if (c[0] > (commands.at(-1)?.[0] ?? this.base?.last[m.seat][0] ?? 0)) commands.push(c)
      if (commands.length > 120) commands.splice(0, commands.length - 120)
    } else {
      if (m.tick < (this.base?.tick ?? 0)) return
      this.base = m
      for (const i of seats) {
        const acknowledged = m.last[i][0]
        const tail = m.queue[i].at(-1)?.[0] ?? acknowledged
        this.commands[i] = [...m.queue[i], ...this.commands[i].filter(([seq]) => seq > tail)]
      }
    }
    this.revision = true
  }
  private take(at: number, c: number) {
    if (c === this.previous && at - this.sampled < 11) return
    this.previous = c & 127
    this.sampled = at
    const item: Command = [++this.seq, at, c]
    const inputs = this.commands[this.seat]
    if (inputs.at(-1)?.[1] === at) inputs.pop()
    inputs.push(item)
    if (inputs.length > 120) inputs.shift()
    if (this.outgoing.at(-1)?.[1] === at) this.outgoing.pop()
    this.outgoing.push(item)
    if (this.outgoing.length > 16) this.outgoing.shift()
  }
  drain(now: number) {
    if (!this.outgoing.length || now - this.lastSend < 25) return
    this.lastSend = now
    const commands = this.outgoing
    this.outgoing = []
    return { t: 'i', r: this.round, commands }
  }
  drive(ms: number, input: () => Input, jitter: number) {
    const base = this.base
    const old = this.predicted
    const target = clamp(
      Math.max(old.tick, Math.floor(ms / TICK_MS)),
      base?.tick ?? 0,
      Math.min(RACE_LIMIT, (base?.tick ?? 0) + 72),
    )
    if (ms < 0) this.take(1, code(input()) & 127)
    else if (!old.cars[this.seat].finish) {
      // Catch up from a slow render without assigning the current key
      // state to an unbounded span of past ticks.
      for (let n = Math.max(old.tick + 1, target - 7, (base?.tick ?? 0) + 1); n <= target; n++)
        this.take(n, code(input()))
    }
    const m = base ? unpackMatch(base) : grid(this.round)
    const last: Two<Command> = base ? [...base.last] : fresh()
    const queue: Two<Command[]> = [[...this.commands[0]], [...this.commands[1]]]
    const was = this.revision
    this.correction = undefined
    this.revision = false
    const compare = () => {
      const own = m.cars[this.seat],
        other = m.cars[this.other]
      this.correction = {
        tick: m.tick,
        base: base?.tick ?? 0,
        own: distance(old.cars[this.seat], own),
        rival: distance(old.cars[this.other], other),
        contact: [old, m].some((p) => p.rub > 0 || p.tick - (p.touch?.tick ?? -1000) < 40),
        age: ms - (base?.tick ?? 0) * TICK_MS,
      }
      for (const seat of seats) {
        const a = old.cars[seat],
          b = m.cars[seat]
        const e = this.smoothing[seat]
        if (a.resets !== b.resets || distance(a, b) > 8) e.s = e.u = 0
        else {
          e.s = clamp(e.s + a.s - b.s, -3, 3)
          e.u = clamp(e.u + a.u - b.u, -1.6, 1.6)
        }
      }
    }
    if (was && old.tick === m.tick && m.tick > 0) compare()
    // Rebase on the last acknowledged *pair* and replay outstanding
    // controls. The short bounded window also covers late remote changes.
    while (m.tick < target) {
      simulate(m, this.track, last, queue)
      if (was && m.tick === old.tick) compare()
      if (m.tick >= target - 8) {
        this.trail[m.tick % 10] = { ...m.cars[this.other] }
        this.recent[m.tick % 96] = { ...m.cars[this.seat] }
      }
    }
    this.predicted = m
    // Only a tick that was resolved by the owner can fire a one-shot.
    // Coalesce successive axle contacts into one sound and camera cue.
    const contact = base?.touch
    if (contact && contact.tick > this.knock && m.tick - contact.tick < 43) {
      if (contact.tick - this.knock >= 21) {
        const speed = (m.cars[0].v + m.cars[1].v) * 0.5
        this.strike = {
          ...contact,
          speed,
          age: 0,
          pan: contact.side * (this.seat ? -1 : 1),
          power: Math.sqrt(clamp(contact.strength / 8)),
          s: contact.s + clamp((speed * (m.tick - contact.tick)) / 120, -3, 15),
        }
      }
      this.knock = contact.tick
    } else if (this.strike) {
      this.strike.age += clamp(ms - this.displayAt, 0, 1000) / 1000
      if (this.strike.age > 0.46) this.strike = undefined
    }
    const gap = Math.abs(m.cars[0].s - m.cars[1].s)
    const closing = Math.abs(m.cars[0].v - m.cars[1].v)
    const far = smooth(10 + closing * 0.18, 34 + closing * 0.22, gap)
    this.buffer = far * clamp(1.5 + jitter * 0.1, 1.5, 5)
    const delta = clamp(ms - this.displayAt, 0, 150)
    this.displayAt = ms
    const ownError = this.smoothing[this.seat]
    for (const seat of seats) {
      const c = m.cars[seat],
        e = this.smoothing[seat]
      const decay = Math.exp(-delta / (seat === this.seat ? 41 : 62))
      e.s *= decay
      e.u *= decay
      const v = { ...c }
      if (seat !== this.seat && this.buffer > 0 && !c.finish) {
        const n = m.tick - Math.floor(this.buffer)
        const a = this.trail[n % 10],
          b = this.trail[(n + 9) % 10]
        if (a?.ticks === n && b?.ticks === n - 1 && a.resets === c.resets && b.resets === c.resets) {
          const f = this.buffer % 1
          v.s = mix(a.s, b.s, f)
          v.u = mix(a.u, b.u, f)
        }
      }
      const weight = seat === this.seat ? 0 : far
      if (!v.finish) {
        v.s += mix(ownError.s, e.s, weight)
        v.u += mix(ownError.u, e.u, weight)
      }
      this.cars[seat] = v
    }
    return m
  }
}
