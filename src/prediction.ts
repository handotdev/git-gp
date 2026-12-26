import { clamp, mix, smooth } from './calendar.ts'
import { grid, pairRail, type Match, type Seat, type Two, type Touch } from './contact.ts'
import { type Course } from './course.ts'
import { bodyYaw, type Car, type Input } from './drive.ts'
import { reach } from './footprint.ts'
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
  private since = -Infinity
  rtt = 0
  jitter = 0
  reset(server: number, local: number) {
    this.measureFrom(local)
    this.previous = -Infinity
    this.offset = this.goal = server - local
  }
  measureFrom(local: number) {
    this.since = local
    this.samples = []
    this.rtt = this.jitter = 0
  }
  pong(sent: number, received: number, server: number) {
    if (sent < this.since) return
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
export type Strike = Touch & { age: number; pan: number; power: number; speed: number; audioOnly: boolean }
export type Correction = {
  tick: number
  base: number
  own: number
  rival: number
  contact: boolean
  age: number
}

// An ordered stall can conceal a stab of the brakes. While the cars
// still have clear road between them, shed a large longitudinal error
// over several frames instead of reversing the rival in a single draw.
// Stop before reach, even on the inside of a tight corner.
function paceRival(
  previous: Car,
  view: Car,
  target: number,
  ahead: number,
  room: number,
  ticks: number,
  spare: number,
) {
  if (
    (room <= 0 && !spare) ||
    previous.finish ||
    previous.resets !== view.resets ||
    previous.v <= 0 ||
    view.v <= 0 ||
    ticks < 0 ||
    ticks > 8
  )
    return
  const dt = ticks / 120
  const min = previous.s + Math.min(previous.v, view.v, 36) * 0.21 * dt
  const max = previous.s + (Math.max(previous.v, view.v) * 1.18 + 22) * dt
  const error = clamp(view.s, min, max) - target
  // A 6 m centre gap leaves 47 cm before the two bounding circles
  // plus a tenth of a metre of air. 'room' already includes curvature.
  const lengthwise = room > 0 ? Math.min(4, error * ahead > 0 ? room * 3 : room + 0.47) : 0
  const limit = Math.max(spare, lengthwise)
  view.s = target + clamp(error, -limit, limit)
}

// A late brake packet can arrive after the leader has already rubbed a
// rail. Allow a little forward travel during the correction only on
// separate lines. Measure the empty road between the rotated wings.
function laneClearance(driver: Car, rival: Car) {
  const side = Math.sign(rival.u - driver.u)
  const width = reach(bodyYaw(driver), side) + reach(bodyYaw(rival), -side)
  return Math.abs(rival.u - driver.u) - width
}

// A delayed steering release can move a car across a lane in a single
// update. Carry its side speed and take up the difference on open road.
// Return to the common timeline before the wings could reach each other.
function easeLane(
  prev: Car,
  view: Car,
  center: number,
  across: number,
  air: number,
  room: number,
  ticks: number,
  stale: number,
) {
  if (ticks < 0 || ticks > 8 || prev.resets !== view.resets || prev.finish) return
  const open = smooth(0, 2, room)
  const free = Math.max(open, smooth(1, 2.08, air))
  if (!free) return
  const dt = ticks / 120
  const next = prev.u + view.side * dt
  const step = 10 * dt
  // When a driver is already moving away, keep a little of that travel
  // in reserve while their last steering signal is getting old.
  const hold = view.side * across > 0 ? clamp((view.side * 9) / 120, -0.6, 0.6) * smooth(24, 54, stale) : 0
  const u = clamp(view.u - hold, next - step, next + step)
  const correction = u - view.u
  if (Math.abs(correction) < 0.0001) return
  const sign = Math.sign(correction)
  const wing = sign * across < 0 ? Math.max(air - 1, open * 1.55) : free * 1.55
  // Share the same 1.55 m allowance with any late braking correction.
  const limit = Math.sqrt(Math.max(0, 1.55 ** 2 - (view.s - center) ** 2))
  const rail = pairRail(bodyYaw(view), sign) - sign * view.u
  view.u += sign * Math.max(0, Math.min(Math.abs(correction), limit, wing, rail))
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
  private restoring = false
  private lostAt = 0
  private blend?: { s: number; u: number; start: number; duration: number }
  cover = 0
  private resumeSeq?: number
  coasting = false
  private commands: Two<Command[]> = [[], []]
  private outgoing: Command[] = []
  private seq = 0
  private previous = NEUTRAL
  private sampled = -Infinity
  private sendAt = -Infinity
  private smoothing: Two<Offset> = [zero(), zero()]
  private displayAt = 0
  private catchingUp = -1
  private trail: Car[] = []
  rivalTrace = (tick: number) => {
    const car = this.trail[tick % 96]
    return car?.ticks === tick ? car : undefined
  }
  recent: Car[] = []
  correction?: Correction
  private knock = -100
  private confirmed: Touch[] = []
  private playedAt = -Infinity
  strike?: Strike
  // A short history of predicted rival poses, in simulation ticks. Use
  // it only well clear of contact. At fighting distance both visible cars
  // are sampled from exactly the same tick as both collision footprints.
  buffer = 0
  lead = 0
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
  get gapMs() {
    const frame = this.base
    if (frame?.gapMs === undefined || this.coasting || this.predicted.tick - frame.tick > 42) return
    const delta = this.seat === 0 ? frame.gapMs : -frame.gapMs
    // A predicted pass can precede the next confirmed frame. Never show
    // the previous leader's advantage beside the new leader's position.
    if (this.lead * delta < 0) return delta
  }
  // Only the server can sustain a scrape. Let pressure drop if a new
  // packet is late instead of looping a hit or a stale contact forever.
  get rubbing() {
    if (!this.base?.rub || this.coasting || this.own.finish || this.rival.finish) return 0
    return this.base.rub * smooth(47, 25, this.predicted.tick - this.base.tick)
  }
  loseControl() {
    if (this.coasting) return
    this.confirmed = []
    this.coasting = true
    this.lostAt = this.displayAt
    this.blend = undefined
    this.resumeSeq = undefined
    // Only controls the owner already saw can be relied on here. Repeating
    // an unacknowledged throttle delays the safety brake on this screen.
    this.commands[this.seat] = [...(this.base?.queue[this.seat] ?? [])]
    this.outgoing = []
    this.revision = true
  }
  // Wait for the first replacement frame. A welcome packet is not a new
  // grid, and its following snapshot may arrive in a later display frame.
  resume(seq: number) {
    this.resumeSeq = seq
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
      if (this.coasting && this.resumeSeq !== undefined) {
        this.coasting = false
        this.restoring = true
        this.seq = this.resumeSeq
        this.resumeSeq = undefined
        this.commands = [[], []]
        this.sampled = this.sendAt = -Infinity
        this.knock = m.touch?.tick ?? this.knock
        this.confirmed = []
        this.strike = undefined
      }
      // Group axles as frames arrive. A late burst can contain the front
      // and rear touch before the next draw. Keep the same onset even if
      // the other screen already drew the first touch on its own.
      if (m.touch && m.touch.tick > this.knock) {
        if (m.touch.tick - this.knock >= 21) {
          this.confirmed.push(m.touch)
          // At 175 ms between strikes only four fit in the audible window.
          if (this.confirmed.length > 4) this.confirmed.shift()
        }
        this.knock = m.touch.tick
      }
      this.base = m
      for (const i of seats) {
        const acknowledged = m.last[i][0]
        const tail = m.queue[i].at(-1)?.[0] ?? acknowledged
        this.commands[i] = [...m.queue[i], ...this.commands[i].filter(([seq]) => seq > tail)]
      }
    }
    this.revision = true
  }
  private take(at: number, c: number, confirm = false) {
    // Close racing benefits from a short confirmed input horizon even on
    // a straight. Seal held controls regularly, still using the same batch cap.
    const [a, b] = this.predicted.cars
    const interval = Math.abs(a.s - b.s) < 15 ? 4 : 11
    if (!confirm && c === this.previous && at - this.sampled < interval) return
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
    // Let a brake or countersteer leave on its own frame immediately
    // after a held update. Permit a burst of three but average 32 packets
    // per second, leaving space for heartbeats and jitter in the relay.
    if (!this.outgoing.length || now < this.sendAt) return
    const interval = 1000 / 32
    this.sendAt = Math.max(this.sendAt, now - interval * 2) + interval
    const commands = this.outgoing
    this.outgoing = []
    return { t: 'i', r: this.round, commands }
  }
  drive(ms: number, input: () => Input, jitter: number) {
    const base = this.base
    const old = this.predicted
    const anchor = base?.tick ?? 0
    const coast = this.coasting && old.tick >= anchor + 72
    const target = clamp(
      Math.max(old.tick, Math.floor(ms / TICK_MS)),
      base?.tick ?? 0,
      Math.min(RACE_LIMIT, coast ? Math.min(old.tick + 8, anchor + 480) : anchor + 72),
    )
    if (!this.coasting && ms < 0) this.take(1, code(input()) & 127)
    else if (!this.coasting && !old.cars[this.seat].finish) {
      // Catch up from a slow render without assigning the current key
      // state to an unbounded span of past ticks.
      for (let n = Math.max(old.tick + 1, target - 7, (base?.tick ?? 0) + 1); n <= target; n++)
        this.take(n, code(input()))
    }
    // Past the normal prediction horizon only continue fail-safe braking.
    // No held key can drive a disconnected car or enter a reconnect batch.
    const m: Match = coast
      ? { ...old, cars: [{ ...old.cars[0] }, { ...old.cars[1] }] }
      : base
        ? unpackMatch(base)
        : grid(this.round)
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
    if (was && !coast && !this.restoring && old.tick === m.tick && m.tick > 0) compare()
    // Rebase on the last acknowledged *pair* and replay outstanding
    // controls. The short bounded window also covers late remote changes.
    while (m.tick < target) {
      simulate(m, this.track, last, queue)
      if (was && !this.restoring && m.tick === old.tick) compare()
      if (m.tick >= target - 10) {
        this.trail[m.tick % 96] = { ...m.cars[this.other] }
        this.recent[m.tick % 96] = { ...m.cars[this.seat] }
      }
    }
    const returning = this.restoring
    if (this.coasting) {
      // A broken socket has no live positions beyond the prediction horizon.
      // Take the picture out before it starts to show a fictitious race.
      this.cover = smooth(470, 640, ms - this.lostAt)
    } else if (returning) {
      const prev = this.own,
        live = m.cars[this.seat]
      this.smoothing = [zero(), zero()]
      this.catchingUp = -1
      // If the outage lasted beyond the last visible frame, resume from
      // the new state under the cover. The other car may have shoved ours
      // several car lengths away. Never drive back through that distance.
      // A background tab can miss the entire loss with no draws.
      if (ms - this.lostAt >= 640) this.cover = 1
      if (this.cover < 1 && prev.resets === live.resets) {
        const s = prev.s - live.s + prev.v * clamp(ms - this.displayAt, 0, 50) * 0.001
        this.blend = { s, u: prev.u - live.u, start: ms, duration: clamp(165 + Math.abs(s) * 24, 165, 330) }
      }
      this.restoring = false
    } else if (this.cover) this.cover = clamp(this.cover - clamp(ms - this.displayAt, 0, 50) / 180)
    this.predicted = m
    // The owner can settle a tick as soon as both sequences extend
    // past it. After a predicted hit, send a held control on the very
    // next draw instead of waiting for the usual four ticks. It goes
    // through the same rate limit and never reports a collision.
    const hit = m.touch?.tick
    if (
      hit &&
      hit > anchor &&
      hit < m.tick &&
      this.sampled > 0 &&
      this.sampled <= hit &&
      !this.coasting &&
      !m.cars[this.seat].finish
    )
      this.take(m.tick, this.previous, true)
    // Only a tick that was resolved by the owner can fire a one-shot.
    // Coalesce successive axle contacts into one sound and camera cue.
    if (this.strike) {
      this.strike.age += clamp(ms - this.displayAt, 0, 1000) / 1000
      if (this.strike.age > 0.46) this.strike = undefined
    }
    // One burst can also contain two distinct hits. Keep their order and
    // leave room for the first attack instead of replacing it with the last.
    while (this.confirmed.length && ms - this.confirmed[0].tick * TICK_MS > 600) this.confirmed.shift()
    if (this.confirmed.length && ms - this.playedAt >= 64) {
      const contact = this.confirmed.shift()!
      this.playedAt = ms
      // A blocked stream can deliver an entire impact late. Give it a
      // quieter sound, without a second camera kick or sparks in empty
      // air. Use elapsed time even when prediction has hit its tick cap.
      const delay = ms - contact.tick * TICK_MS
      const speed = (m.cars[0].v + m.cars[1].v) * 0.5
      this.strike = {
        ...contact,
        speed,
        age: 0,
        pan: contact.side * (this.seat ? -1 : 1),
        audioOnly: delay > 250,
        power: Math.sqrt(clamp((contact.strength - 0.17) / 6.8)) * (1 - 0.62 * smooth(210, 500, delay)),
        s: contact.s + clamp((speed * (m.tick - contact.tick)) / 120, -3, 15),
      }
    }
    const gap = Math.abs(m.cars[0].s - m.cars[1].s)
    const closing = Math.abs(m.cars[0].v - m.cars[1].v)
    const far = smooth(10 + closing * 0.18, 34 + closing * 0.22, gap)
    const rival = m.cars[this.other],
      driver = m.cars[this.seat]
    const ahead = rival.s - driver.s
    // Treat two nearly level noses as side by side. Require half a metre
    // to call a pass, then keep the position down to a quarter metre.
    // Tiny alternating corrections should never flip P1 and P2.
    const lead = -ahead
    this.lead = Math.abs(lead) >= (lead * this.lead > 0 ? 0.25 : 0.5) ? lead : 0
    const inside =
      gap > 6 && gap < 12 ? this.track.at((driver.s + rival.s) * 0.5).k * (driver.u + rival.u) * 0.5 : 0
    const room = gap - 6 - clamp(inside, 0, 0.17) * 6.6
    // The range of possible positions after losing an acceleration
    // change grows quadratically. Keep up to 75 ms of the leader's path
    // when no fresh controls or snapshots arrived for over 200 ms.
    const unknown = m.tick - Math.max(last[this.other][1], anchor)
    if (unknown > 24) this.catchingUp = m.tick + 30
    // A leader pulling away can afford more buffer. A slowing car
    // already loses ground, especially if it is touching the outside
    // rail. Reserve less path then, or when the lines are separate.
    const air =
      gap < 15 && !m.rub && (m.tick <= this.catchingUp || this.rival.s - rival.s > 0.018)
        ? laneClearance(driver, rival)
        : 0
    const apart = smooth(1, 2.08, air)
    let stale = 0
    if (unknown > 24 && ahead > 0 && rival.v > 0 && room > 0 && !m.rub && !this.coasting) {
      const metres = 2 + 1.5 * smooth(-3, 2.5, rival.v - driver.v)
      const ticks = Math.min(9, (metres * 120) / rival.v)
      stale = ticks * clamp((unknown - 24) / 31) ** 2 * smooth(0, 1, room) * (1 - 0.5 * apart)
    }
    this.buffer = Math.max(stale, far * clamp(1.5 + jitter * 0.1, 1.5, 5))
    const delta = clamp(ms - this.displayAt, 0, 150)
    this.displayAt = ms
    // Decay both offsets first. Reading a half-updated array skews the
    // displayed gap on the blue seat by one frame of the camera spring.
    for (const seat of seats) {
      const e = this.smoothing[seat]
      // Short, velocity-limited recapture on the way back from an outage.
      const scale = Math.max(
        seat === this.seat ? 41 : 62,
        Math.abs(e.s) * (e.s > 0 && m.cars[seat].v < 12 ? 130 : 30),
        Math.abs(e.u) * 78,
      )
      const decay = Math.exp(-delta / scale)
      e.s *= decay
      e.u *= decay
    }
    const ownError = this.smoothing[this.seat]
    const join = this.blend
    // If a packet reveals a knock that already happened, absorb a few
    // centimetres with the same spring on both views. Never split a pair.
    if (
      !returning &&
      !join &&
      m.rub &&
      ahead > 0 &&
      m.tick <= this.catchingUp &&
      m.tick > old.tick &&
      !this.coasting &&
      driver.v > 0 &&
      rival.v > 0 &&
      !rival.finish &&
      !driver.finish &&
      this.rival.resets === rival.resets &&
      this.own.resets === driver.resets
    ) {
      const step = m.tick - old.tick
      const reserve = Math.min(0.26, driver.v * step * 0.004)
      ownError.s += clamp(this.rival.s - rival.s - ownError.s, 0, reserve)
    }
    for (const seat of seats) {
      const c = m.cars[seat],
        e = this.smoothing[seat]
      const v = { ...c }
      if (seat !== this.seat && this.buffer > 0 && !c.finish) {
        const n = m.tick - Math.floor(this.buffer)
        const a = this.rivalTrace(n),
          b = this.rivalTrace(n - 1)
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
      if (
        !returning &&
        !join &&
        seat !== this.seat &&
        !v.finish &&
        !m.rub &&
        !this.coasting &&
        (m.tick <= this.catchingUp || v.s < this.cars[seat].s)
      ) {
        const spare = this.rival.s - v.s > 0.018 ? apart * 1.55 : 0
        paceRival(this.cars[seat], v, c.s + ownError.s, ahead, room, m.tick - old.tick, spare)
        if (m.tick <= this.catchingUp)
          easeLane(
            this.cars[seat],
            v,
            c.s + ownError.s,
            c.u - driver.u,
            air,
            room,
            m.tick - old.tick,
            unknown,
          )
      }
      this.cars[seat] = v
    }
    if (join) {
      const w = smooth(join.duration, 0, ms - join.start)
      if (!w || this.own.finish || this.own.resets !== old.cars[this.seat].resets) this.blend = undefined
      else {
        // Keep the same visual adjustment for both cars, with enough
        // clearance for the rotated wings next to either barrier.
        let u = join.u * w
        for (const c of this.cars) {
          const yaw = bodyYaw(c)
          u = clamp(u, -pairRail(yaw, -1) - c.u, pairRail(yaw, 1) - c.u)
        }
        for (const c of this.cars) {
          c.s += join.s * w
          c.u += u
        }
      }
    }
    // Wait until the displayed and simulated order agree to call a pass.
    if (apart && this.lead * (this.own.s - this.rival.s) < 0) this.lead = 0
    return m
  }
}
