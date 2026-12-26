// The clock, packet layout and two-car integrator are shared by Chrome,
// WebKit and the room owner. No graphics or browser APIs belong here.
import { demo, year, type Year } from './calendar.ts'
import { dailyTrack, generation, type Course } from './course.ts'
import { grid, stepPair, type Match, type Seat, type Two } from './contact.ts'
import { HANDLING, HZ, start, type Car } from './drive.ts'
import { digest, id, keys } from './replay.ts'

// Includes contact geometry, input timing and the lights handshake.
export const PROTOCOL = 4
// Check a rendered frame in the final hold, after all five lights are on.
export const CHECK_LIGHTS = 1250
export const COMMIT_START = 460
export const TICK_MS = 1000 / HZ
// This is input *arrival* headroom at the authority. Clients drive at
// the synchronized present, never waiting for an input to make a round trip.
export const HEADROOM = 92
// Extra ticks available to an ordered burst after a radio / TCP stall.
// A present client can still be one frame ahead of the owner's clock.
const RESERVE = 32
const QUEUE = 48
export const NEUTRAL = 7
export const RACE_LIMIT = 4 * 60 * HZ
export const LAST_CAR = 45 * HZ
export const REJOIN = 15000
export const seats = [0, 1] as const

export function raceYear(value: unknown): Year {
  if (value === null) return demo()
  const data = year(value)
  if (data.origin !== 'github') throw Error('GitHub or demo required')
  return dailyTrack(data)
}

export function signature(t: Course) {
  // Compare generated geometry too. Same dates with different generator
  // code are not agreement, even when a client has old cached assets.
  const geometry = t.knots
    .filter((_, i) => i % 12 === 0)
    .map((p) => [p.s, p.z, p.y, p.bank].map((v) => Math.round(v * 1e4)))
  const y = t.cal.data
  return [PROTOCOL, HANDLING, generation(y), id(y), digest(JSON.stringify(geometry))].join('.')
}

export type Phase = 'lobby' | 'grid' | 'race' | 'result'
export type Outcome = {
  times: Two<number>
  winner: Seat | null
  margin: number | null
  why: 'finish' | 'timeout' | 'left'
}
export function result(m: Match, why: Outcome['why'] = 'finish', departed?: Seat): Outcome {
  const [a, b] = m.cars.map((c) => c.finish)
  return {
    times: [a, b],
    winner:
      a === b ? (a || departed === undefined ? null : departed === 0 ? 1 : 0) : a && (!b || a < b) ? 0 : 1,
    margin: a && b ? Math.abs(a - b) : null,
    why,
  }
}
export type Status = {
  t: 'status'
  r: number
  phase: Phase
  rematch?: boolean
  armed: boolean
  connected: Two<boolean>
  prepared: Two<boolean>
  ready: Two<boolean>
  again: Two<boolean>
  launch: number
  duration: number
  now: number
  outcome?: Outcome
}
export type Welcome = {
  t: 'seat'
  id: string
  ticket: string
  seat: Seat
  date: Year | null
  tag: string
  now: number
  r: number
  seq: number
}
export type Command = [seq: number, tick: number, code: number]
export type Frame = {
  t: 'frame'
  r: number
  now: number
  tick: number
  // Red's elapsed time minus Blue's at the trailing car's station.
  gapMs?: number
  cars: Two<number[]>
  touch: Match['touch']
  rub: number
  last: Two<Command>
  queue: Two<Command[]>
}
export type Patch = { t: 'input'; r: number; seat: Seat; commands: Command[] }
export type WireMessage =
  Welcome | Frame | Status | Patch | { t: 'pong'; now: number; stamp: number } | { t: 'error'; why: string }

const fields = [...Object.keys(start()), 'bump'] as (keyof Car)[]
const finishIndex = fields.indexOf('finish')
export const packedFinish = (v: number[]) => v[finishIndex]
export const packCar = (c: Car) => fields.map((k) => Number(c[k] ?? 0))
export function unpackCar(v: number[]): Car {
  const c: Car = start()
  for (let j = 0; j < fields.length; j++) {
    const key = fields[j]
    if (key === 'onRail') c.onRail = !!v[j]
    else c[key] = v[j]
  }
  return c
}
export function unpackMatch(frame: Frame): Match {
  return {
    tick: frame.tick,
    touch: frame.touch,
    rub: frame.rub,
    cars: [unpackCar(frame.cars[0]), unpackCar(frame.cars[1])],
  }
}

export function validCommand(c: unknown): c is Command {
  return (
    Array.isArray(c) &&
    c.length === 3 &&
    c.every(Number.isSafeInteger) &&
    c[0] > 0 &&
    c[0] < 1000000 &&
    c[1] >= 1 &&
    c[1] <= RACE_LIMIT + 1 &&
    c[2] >= 0 &&
    c[2] < 256 &&
    (c[2] & 15) !== 15
  )
}

// Apply a reset once. A silent controller first coasts, then brakes
// without engaging reverse. The same decay runs during prediction.
export function controls(last: Command, tick: number, c: Car) {
  const age = tick - last[1]
  if (age > 32) return age > 58 && c.v > 1 ? NEUTRAL + 32 : NEUTRAL
  return age === 0 ? last[2] : last[2] & 127
}

export function simulate(m: Match, course: Course, last: Two<Command>, queue: Two<Command[]>) {
  const tick = m.tick + 1
  for (const seat of seats) {
    const q = queue[seat]
    while (q.length && q[0][1] <= tick) last[seat] = q.shift()!
  }
  const a = controls(last[0], tick, m.cars[0]),
    b = controls(last[1], tick, m.cars[1])
  stepPair(m, course, [keys(a), keys(b)])
  return a | (b << 8)
}

export function fresh(): Two<Command> {
  return [
    [0, 0, NEUTRAL],
    [0, 0, NEUTRAL],
  ]
}

// The owner records just the centreline distance at each confirmed tick.
// Forward steps are indexed by their starting station. After reversing or
// recovering, a new crossing supersedes the earlier one at that station.
export class PassageTimes {
  private positions = [0]
  private forward: number[] = []
  record(s: number) {
    const i = this.positions.length - 1
    const start = this.positions[i]
    if (s > start) {
      while (this.forward.length && this.positions[this.forward.at(-1)!] >= start) this.forward.pop()
      this.forward.push(i)
    }
    this.positions.push(s)
  }
  at(s: number, finish = 0) {
    let lo = 0,
      hi = this.forward.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.positions[this.forward[mid]] <= s) lo = mid + 1
      else hi = mid
    }
    if (!lo) return
    const i = this.forward[lo - 1]
    const a = this.positions[i],
      b = this.positions[i + 1]
    if (s > b) return
    const start = i * TICK_MS
    // The timing beam can be crossed partway through the last tick.
    const end = finish && b === this.positions.at(-1) ? finish : (i + 1) * TICK_MS
    return start + ((s - a) / (b - a)) * (end - start)
  }
}

export class Authority {
  track: Course
  match: Match
  round: number
  queue: Two<Command[]> = [[], []]
  last = fresh()
  firstFinish = 0
  private passages = [new PassageTimes(), new PassageTimes()]
  constructor(t: Course, round: number) {
    this.track = t
    this.match = grid(round)
    this.round = round
  }
  seq(seat: Seat) {
    return (this.queue[seat].at(-1) ?? this.last[seat])[0]
  }
  accept(seat: Seat, batch: unknown, elapsed = 0): Command[] | undefined {
    if (!Array.isArray(batch) || !batch.length || batch.length > 16 || !batch.every(validCommand)) return
    const q = this.queue[seat]
    const tick = this.match.tick
    // If the peer stalls, an on-time client can be ahead of the current
    // simulation. Bound both the lead on the actual clock and queue size.
    const latest = Math.max(tick + 32, Math.floor(elapsed / TICK_MS) + 6)
    const accepted: Command[] = []
    let last = q.at(-1) ?? this.last[seat]
    for (const [seq, n, c] of batch) {
      if (seq <= last[0] || n < tick - 72) continue
      if (n > latest || seq > last[0] + 1024) return
      // A slow owner can also miss a pump. Ignore excess on-time input
      // until it catches up instead of disconnecting a healthy sender.
      if (n > tick + QUEUE) continue
      // Late controls take effect on the first unresolved tick. Never
      // rewind either car, let a duplicate spend a boost, or accept an
      // unbounded queue from a clock that ran ahead.
      const at = Math.max(tick + 1, n, last[1])
      last = [seq, at, c]
      accepted.push(last)
    }
    // Merge each tick in place. Unique future ticks are bounded by QUEUE.
    for (const command of accepted) {
      const tail = q.at(-1)
      if (tail?.[1] === command[1]) {
        command[2] |= tail[2] & 128
        q.pop()
      }
      q.push(command)
    }
    return accepted
  }
  // Newer controls can only replace the last stamp or follow it. Resolve
  // the shared prefix immediately, even inside the usual arrival budget.
  // During a stall, leave a short unresolved window for a steering tap and
  // its release arriving together. Neither browser waits for this clock.
  target(elapsed: number) {
    const due = Math.floor((elapsed - HEADROOM) / TICK_MS)
    let known = Math.floor(elapsed / TICK_MS)
    let reserve = 0
    for (const seat of seats) {
      if (this.match.cars[seat].finish) continue
      const stamp = (this.queue[seat].at(-1) ?? this.last[seat])[1]
      known = Math.min(known, stamp - 1)
      // There is no held control to preserve before the first sample.
      if (!stamp) continue
      // Pay back the reserve as the stale controller coasts and stops.
      // No silent seat can pin physics or delay a finish indefinitely.
      const behind = due - stamp
      reserve = Math.max(reserve, Math.min(RESERVE, behind, 72 - behind))
    }
    return Math.max(known, due - reserve)
  }
  advance(to: number, record?: (packed: number) => void, impact?: () => void) {
    const m = this.match
    const target = Math.min(to, m.tick + 48, RACE_LIMIT)
    while (m.tick < target) {
      const touch = m.touch
      const packed = simulate(m, this.track, this.last, this.queue)
      for (const i of seats) this.passages[i].record(m.cars[i].s)
      record?.(packed)
      // A burst can span two separate knocks. Preserve the first one.
      if (touch !== m.touch && m.tick < target) impact?.()
      if (m.cars[0].finish || m.cars[1].finish) {
        if (!this.firstFinish) this.firstFinish = m.tick
        if (m.cars[0].finish && m.cars[1].finish) return result(m)
        if (m.tick - this.firstFinish >= LAST_CAR) return result(m, 'timeout')
      }
    }
    if (m.tick === RACE_LIMIT) return result(m, 'timeout')
  }
  private gapMs() {
    const { cars, tick } = this.match
    const [red, blue] = cars
    if (red.finish && blue.finish) return red.finish - blue.finish
    if (red.s === blue.s) return 0
    const leader = red.s > blue.s ? 0 : 1
    const station = cars[1 - leader].s
    if (station < 0) return
    const crossed = this.passages[leader].at(station, cars[leader].finish)
    if (crossed === undefined) return
    return (leader ? 1 : -1) * Math.round(tick * TICK_MS - crossed)
  }
  frame(now: number): Frame {
    const m = this.match
    return {
      t: 'frame',
      r: this.round,
      now,
      tick: m.tick,
      gapMs: this.gapMs(),
      cars: [packCar(m.cars[0]), packCar(m.cars[1])],
      touch: m.touch,
      rub: m.rub,
      last: this.last,
      queue: this.queue,
    }
  }
}
