import { clamp, mix, smooth } from './calendar.ts'
import { HALF, LIMIT, type Course, type Turn } from './course.ts'
export const HZ = 120,
  DT = 1 / HZ,
  MAX_TICKS = HZ * 600
// Keep a few car lengths of paved starting grid available for backing up.
export const GRID_BACK = -36
export const REVERSE_SPEED = 11.5
// The pedal and grip revision is independent of course generation.
// 1 is forward only. 2 adds reverse. 3 adds static grip. 4 resolves rail
// impulses. 5 keeps the driver's line under braking and in reverse.
// 6 gives a corner drift an entry window and a deliberate release.
export const HANDLING = 6
export type Handling = 1 | 2 | 3 | 4 | 5 | typeof HANDLING
export const BOOST_CHARGE = 0.56
export const BOOST_DURATION = 1.61
const DRIFT_ENTRY = 0.18
const DRIFT_EXIT_TICKS = Math.round(0.3 * HZ)
const DRIFT_CURVATURE = 0.0015
const REVERSE_HOLD = Math.round(0.22 * HZ)
export type Input = { turn: number; gas: boolean; brake: boolean; drift: boolean; reset: boolean }
export const idle = (): Input => ({ turn: 0, gas: false, brake: false, drift: false, reset: false })
export const time = (ms: number) => {
  const n = Math.max(0, Math.round(ms))
  return (
    Math.floor(n / 60000) +
    ':' +
    String(Math.floor(n / 1000) % 60).padStart(2, '0') +
    '.' +
    String(n % 1000).padStart(3, '0')
  )
}
export const gap = (ms: number) =>
  (ms > 0 ? '+' : ms < 0 ? '−' : '±') + (Math.abs(Math.round(ms)) / 1000).toFixed(3)
export function start() {
  return {
    s: 0,
    v: 0,
    brakeHold: 0,
    u: 0,
    side: 0,
    turn: 0,
    slip: 0,
    charge: 0,
    chargeDirection: 0,
    chargeUntil: 0,
    boostedTurn: 0,
    chargedAt: -200,
    boost: 0,
    clean: 0,
    hit: 0,
    onRail: false,
    impact: 0,
    contact: 0,
    slowYaw: 0,
    yawOffset: 0,
    spin: 0,
    hits: 0,
    boosts: 0,
    safe: 0,
    finish: 0,
    ticks: 0,
    peak: 0,
    resets: 0,
    dist: 0,
    accel: 0,
  }
}
// Bump is a second yaw envelope used only by the shared two-car step.
// A brush with the other car must not trigger the rail HUD or kill a drift.
export type Car = ReturnType<typeof start> & { bump?: number }
export const inReverse = (c: Car) => c.v < 0 || c.s <= GRID_BACK
// A reversing car still faces down the course. Steering now carries the
// rear wheels toward the requested side while the nose swings away.
function rollingYaw(c: Pick<Car, 'v' | 'side' | 'slip'>) {
  return Math.atan2(c.side * clamp(c.v * 0.5, -1, 1), Math.abs(c.v) + 3) + 0.27 * c.slip
}
// Collision inertia belongs to the contact. Do not keep filtering the
// driver's next turn through the old collision's angular spring.
type Rotation = { slowYaw?: number; yawOffset?: number; hit?: number; bump?: number }
export function visibleOffset(c: Rotation) {
  return (
    (c.slowYaw ?? 0) +
    (c.yawOffset ?? 0) * (c.hit === undefined ? 1 : smooth(0, 0.38, Math.max(c.hit, c.bump ?? 0)))
  )
}
export function bodyYaw(c: Pick<Car, 'v' | 'side' | 'slip'> & Rotation) {
  return rollingYaw(c) + visibleOffset(c)
}

// Project the rotated wings and wheels onto the wall normal. A nose or
// tail strike has a moment arm. A parallel scrape loads both axles.
export function railLimit(angle: number) {
  return HALF - 1.14 * Math.cos(angle) - 2.38 * Math.abs(Math.sin(angle))
}
type StepOptions = { deferFinish: boolean; rail: (yaw: number, side: number) => number }
function rails(c: Car, previous: number, dt: number, options?: StepOptions) {
  const speed = Math.abs(c.v)
  const rolling = rollingYaw(c) + c.slowYaw
  let yaw = rolling
  c.contact = 0
  c.impact *= 1 - 4.6 * dt
  if (c.hit || Math.abs(c.yawOffset) + Math.abs(c.spin) > 0.0003) {
    // Tyres gradually align the chassis to its travel. Keep steering live
    // during a slide. A car at rest cannot rotate about its centre.
    const grip = smooth(0, 5, speed)
    c.spin += ((rolling - previous) * 52 * grip - 10.5 * c.spin) * dt
    c.spin *= Math.min(1, speed * 2)
    yaw = previous + c.spin * dt
  }
  const bound = options ? options.rail(yaw, Math.sign(c.u)) : railLimit(yaw)
  if (Math.abs(c.u) >= bound) {
    const sign = Math.sign(c.u)
    const sin = Math.sin(yaw)
    const lever = 2.38 * Math.cos(yaw) * clamp((sign * sin) / 0.045, -1, 1) - sign * 1.14 * sin
    const normal = sign * (c.side + lever * c.spin)
    c.u = sign * bound
    if (normal > 0.0001 && speed > 0) {
      // Rigid body impulse per unit mass. I/m is the squared radius of
      // gyration. Only the closing velocity of the contact point bounces.
      const inertia = 3.05
      const restitution = 0.19 * smooth(1, 17, normal)
      const impulse = ((1 + restitution) * normal) / (1 + (lever * lever) / inertia)
      c.spin = clamp(c.spin - (sign * lever * impulse) / inertia, -3.65, 3.65)
      const load = Math.max(impulse, sign * (c.side + lever * c.spin) + restitution * normal)
      const tangent = Math.sqrt(Math.max(0, speed * speed - c.side * c.side))
      c.side = clamp(c.side - sign * load, -speed, speed)
      // Friction removes tangential momentum while in contact. A glancing
      // blow keeps almost all the speed. Driving into the rail keeps scrubbing.
      const friction = (0.11 + 0.27 * smooth(29, 57, speed) + 0.46 * smooth(2, 21, normal)) * load
      const drag = 20 * smooth(27, 48, speed) * dt
      const along = Math.max(0, tangent - friction - drag)
      const remaining = Math.min(speed, Math.hypot(along, c.side))
      c.v = Math.sign(c.v) * remaining
      c.accel -= (speed - remaining) * 7
      if (!c.hit) c.hits++
      c.hit = 0.46
      c.onRail = true
      c.impact = Math.max(c.impact, smooth(0, 22, normal), 0.16 * smooth(2, 30, speed))
      c.contact = lever
      c.boost = c.charge = c.clean = 0
    }
  }
  // An impulse changes velocity immediately, never the heading itself.
  c.yawOffset = yaw - (rollingYaw(c) + c.slowYaw)
}

function clearCharge(c: Car) {
  c.charge = c.chargeDirection = c.chargeUntil = 0
}

function cornerBoost(c: Car, t: Course, curvature: number, held: boolean, sliding: boolean) {
  // Repeated releases in one continuous sweeper shouldn't beat a clean exit.
  // A straight or a change of direction opens the next corner.
  if (c.boostedTurn && curvature * c.boostedTurn < 0.0005) c.boostedTurn = 0
  if (c.boostedTurn) return
  // Test after rail resolution so even a strike on the release tick cancels it.
  if (c.clean <= 0.61 || c.v <= 31 || c.s - c.chargedAt <= 65) {
    clearCharge(c)
    return
  }
  if (c.charge && c.ticks > c.chargeUntil) clearCharge(c)
  if (!held) {
    if (c.charge >= BOOST_CHARGE) {
      c.boost = BOOST_DURATION
      c.boosts++
      c.chargedAt = c.s
      c.boostedTurn = c.chargeDirection
    }
    clearCharge(c)
    return
  }

  // Unwinding the wheel or briefly countersteering preserves the meter.
  // Only releasing Drift spends it, even if the brake is still down.
  if (!sliding) return
  const inTurn = curvature * c.turn > DRIFT_CURVATURE
  if (!inTurn && t.at(c.s + c.v * DRIFT_ENTRY).k * c.turn <= DRIFT_CURVATURE) return
  const direction = Math.sign(c.turn)
  if (direction !== c.chargeDirection) clearCharge(c)
  // Preview credit alone can never arm a boost or prolong a full meter.
  const limit = inTurn ? BOOST_CHARGE : BOOST_CHARGE * 0.4
  if (!inTurn && c.charge >= limit) return
  c.charge = Math.min(limit, c.charge + DT * Math.abs(c.turn) * 1.5)
  c.chargeDirection = direction
  c.chargeUntil = c.ticks + DRIFT_EXIT_TICKS
}

export function tick(
  c: Car,
  t: Course,
  input: Input,
  handling: Handling = HANDLING,
  options?: StepOptions,
) {
  if (c.finish || c.ticks >= MAX_TICKS) return
  if (input.reset) {
    const { safe, ticks, hits, boosts, peak, resets, dist } = c
    Object.assign(c, start(), {
      safe,
      s: safe,
      ticks,
      hits,
      boosts,
      peak,
      resets: resets + 1,
      dist,
      v: clamp(c.v, 0, 14),
    })
    c.ticks++
    return
  }
  const dt = DT,
    p = t.at(c.s),
    classic = t.cal.data.generator === 1,
    physical = handling >= 4 && !classic,
    nose = rollingYaw(c) + c.slowYaw,
    heading = nose + c.yawOffset,
    v = c.v
  c.ticks++
  c.boost = Math.max(0, c.boost - dt)
  c.hit = Math.max(0, c.hit - dt)
  c.clean += dt
  const steer = clamp(input.turn, -1, 1)
  c.turn += (steer - c.turn) * dt * (steer ? 10 : 12)
  const sliding = (input.drift || input.brake) && Math.abs(c.turn) > 0.32 && v > 31 && c.hit <= 0
  c.slip += ((sliding ? c.turn : 0) - c.slip) * dt * (sliding ? 6 : 3.9)
  const drift = Math.abs(c.slip)
  const f = smooth(18, 68, v)
  const demand = p.k * v * v
  // Lane-relative dynamics. Steering assist carries part of the load.
  // At high speed tyre saturation leaves an outward pull on tight exits.
  const saturation = smooth(47, 78, Math.abs(demand))
  const pull = demand * (classic ? 0.46 + 0.244 * f : (0.79 + 0.25 * f) * (1 + saturation)) + p.bank * 14
  const lateral = (29 + f * 20) * clamp(Math.abs(v) / 18) * c.turn
  const damping = classic ? 3.37 - 0.79 * drift : 3.2 - 0.67 * drift
  const grip = classic
    ? 1 - 0.24 * smooth(30, 65, Math.abs(demand)) + 0.17 * drift
    : 1 - 0.29 * smooth(30, 75, Math.abs(demand)) + 0.1 * drift
  const edge = smooth(5.1, LIMIT, Math.abs(c.u))
  // At low speed the tyres hold their line on a bank. In reverse the
  // only lateral inputs are steering, existing momentum and rail contact.
  const stopping = handling >= 5 && (v < 0 || input.brake || !input.gas)
  const load = stopping ? smooth(12, 24, v) : 1
  let force = lateral * grip - pull * load - c.side * damping
  // Once a wall has been loaded, leave the exit to the driver. Kerb
  // grip resumes only after the car has made it back to the tarmac.
  if (!edge) c.onRail = false
  const assist = stopping && input.brake && !steer ? 0 : edge * load
  if (!c.onRail) force -= assist * Math.sign(c.u) * 6
  // On a clean run the outer kerb helps catch a slide. Take the energy
  // out of outward motion only, so lifting or countersteering still works.
  // No help when coasting hands-off or scraping a rail. A frozen v1 ghost
  // and its challenger both retain the original dynamics.
  if (assist && !classic && !c.onRail) {
    const side = Math.sign(c.u)
    const catchSlide = smooth(0.42, 0.95, c.clean) * smooth(0.02, 0.45, Math.abs(c.turn) + drift)
    force -=
      side *
      assist *
      catchSlide *
      (1 - 0.95 * smooth(49, 78, Math.abs(demand))) *
      (22 + 4.2 * Math.max(0, c.side * side))
  }
  c.side += force * dt
  // Bank load cannot roll a stationary tyre sideways. Catch the last
  // fraction of lateral motion smoothly as the wheels come to rest.
  if (handling >= 3 && Math.abs(v) < 1.5 && (v === 0 || (v > 0 ? !input.gas : !input.brake)))
    c.side *= smooth(0, 1.5, Math.abs(v))
  // Near a stop there isn't enough velocity to infer a heading. Follow
  // the steering arc by wheel travel, so braking to zero keeps the nose
  // pointed where it stopped and reverse starts along that same line.
  const crawl = physical && (stopping || c.slowYaw) && (!c.onRail || !v) ? smooth(9, 4, Math.abs(v)) : 0
  const angle = clamp(nose + (v * dt * c.turn * crawl) / 10, -0.64, 0.64)
  if (crawl) c.side = mix(c.side, v * Math.sin(angle), crawl)
  c.u += c.side * dt
  const old = c.s
  const pedal = classic
    ? (input.gas ? 16.4 * (1 - 0.55 * f) : 0) - (input.brake ? (sliding ? 8 : 23) : 0)
    : input.brake
      ? -28
      : input.gas
        ? 19.5 * (1 - 0.52 * f)
        : 0
  let speed = pedal - 1.95 - 0.00098 * v * v - 9 * p.grade
  const outside = clamp(-p.k * c.u * 28)
  const scrub = smooth(18, 58, Math.abs(demand)) * (2.9 + outside * 6.45) * (1 - 0.73 * drift)
  speed -= 1.01 * drift + 0.22 * Math.abs(c.turn) + 0.013 * Math.abs(c.side) ** 2 + scrub + edge * 1.67
  if (c.boost > 0 && input.gas && (classic || !input.brake)) speed += 14
  if (!classic) speed -= saturation * 7
  if (v > 76) speed -= (v - 76) * (c.boost ? 1.6 : 3.4)
  // The brake is a stop first. Holding it alone through a short neutral
  // engages reverse. Lifting it brings the car to a controlled stop. Gas
  // brakes the reverse roll before first gear takes over.
  const backing = input.brake && !input.gas && v <= 0 && handling >= 2
  c.brakeHold = backing ? Math.min(REVERSE_HOLD, c.brakeHold + 1) : 0
  if (v < 0 || c.brakeHold === REVERSE_HOLD) {
    c.charge = c.boost = 0
    const limit = Math.min(REVERSE_SPEED, Math.max(0.8, (c.s - GRID_BACK) * 2))
    const demand = backing ? -10.5 - p.grade * 9 : input.gas ? 26 : 10
    c.v = clamp(v + dt * demand, -limit, 0)
    if (c.s <= GRID_BACK) c.v = 0
    speed = (c.v - v) / dt
  } else {
    c.v = clamp(v + speed * dt, 0, 87)
  }
  c.accel = mix(c.accel, speed, 0.08)
  if (crawl || c.slowYaw) {
    // Blend back into the rolling tyre model over distance. A time-based
    // blend would rotate the car while it was parked.
    const difference = angle - rollingYaw(c)
    const travel = (Math.abs(v) * dt * (1 - crawl)) / 8
    c.slowYaw = difference - clamp(difference, -travel, travel)
  }
  if (physical) {
    rails(c, heading, dt, options)
    // At parking speed the final contact angle becomes part of the
    // steering arc. It must not vanish as the impact animation expires.
    if (handling >= 5 && c.yawOffset && Math.abs(c.v) < 12) {
      const carried = c.yawOffset * smooth(12, 6, Math.abs(c.v))
      c.slowYaw += carried
      c.yawOffset -= carried
    }
  } else if (Math.abs(c.u) > LIMIT) {
    if (!c.hit) {
      c.v *= classic ? 0.79 : 0.65
      c.hits++
    }
    c.hit = 0.46
    c.impact = 1
    c.u = Math.sign(c.u) * (LIMIT - 0.02)
    c.side = -Math.sign(c.u) * Math.max(3.5, Math.abs(c.side) * 0.54)
    c.boost = 0
    c.charge = 0
    c.clean = 0
    c.v = Math.sign(c.v) * Math.max(0, Math.abs(c.v) - 14 * dt)
  }
  if (handling >= 6) {
    cornerBoost(c, t, p.k, input.drift, sliding)
  } else {
    // Preserve the automatic release and brake-only charging on old tapes.
    if (sliding && p.k * c.turn > 0.0015 && c.clean > 0.61 && c.s - c.chargedAt > 65)
      c.charge += dt * Math.abs(c.turn) * 1.5
    if (!sliding && c.charge > 0) {
      if (c.charge > 0.56 && c.clean > 1 && Math.abs(c.u) < LIMIT - 0.75) {
        c.boost = 1.61
        c.boosts++
        c.chargedAt = c.s
      }
      c.charge = 0
    }
  }
  // Convert tyre path length to centreline station, taking the inside line
  // seriously. Past a rail only the lost speed and elapsed time carry on.
  if (handling >= 3 && c.v === 0) c.side = 0
  const rate = Math.sqrt(Math.max(0, c.v * c.v - c.side * c.side)) / (1 - c.u * p.k)
  c.s = Math.max(GRID_BACK, c.s + Math.sign(c.v) * rate * dt)
  c.dist += c.v * dt
  c.peak = Math.max(c.peak, c.v)
  // Recovery must never become a forward shortcut after backing over a beam.
  if (c.s < c.safe) c.safe = Math.max(0, Math.floor(c.s / 90) * 90)
  if (c.s < t.length && c.s >= c.safe + 90 && Math.abs(c.u) < 5.9 && c.clean > 0.65)
    c.safe = Math.floor(c.s / 90) * 90
  if (!options?.deferFinish) crossLine(c, t, old)
}

// A wheel-to-wheel push can move either car across the beam within this
// step. Solo still tests immediately after the original integration.
export function crossLine(c: Car, t: Course, old: number) {
  if (!c.finish && c.s >= t.length) {
    c.finish = Math.round(1000 * DT * (c.ticks - 1 + (t.length - old) / (c.s - old)))
    c.s = t.length
  }
}
// Positive when the approach speed exceeds the available braking distance.
// A driver following the HUD needs time to react before the braking point.
export function brakeMargin(c: Car, corner: Turn, reaction = 0) {
  const distance = Math.max(0, corner.s - c.s - 16 - reaction * c.v)
  return c.v - Math.sqrt(corner.speed ** 2 + 2 * 38 * distance)
}
export function pilot(c: Car, t: Course, style = 0): Input {
  if (t.cal.data.generator !== 1) {
    const aim = t.at(c.s + c.v * 0.34),
      p = t.at(c.s + c.v * 0.14)
    const line = clamp(aim.k * 340, -4, 4) + style
    const turn = clamp(((line - c.u) * 5.2 - 0.4 * c.side + p.k * c.v * c.v + p.bank * 14) / 44, -1, 1)
    const drift = Math.abs(turn) > 0.45 && c.v > 43 && p.k * turn > 0.0015
    const next = t.turns.find((a) => a.s > c.s + 12)
    const brake = !!next && brakeMargin(c, next) > (c.accel < -18 ? -1.3 : 0)
    return { gas: !brake, turn, drift, brake, reset: false }
  }
  const aim = t.at(c.s + c.v * 0.34),
    p = t.at(c.s + c.v * 0.11)
  const line = clamp(aim.k * 460, -4.6, 4.6) + style
  const turn = clamp(
    ((line - c.u) * 5.2 - 0.35 * c.side + p.k * c.v * c.v * 0.675 + p.bank * 14) / 46,
    -1,
    1,
  )
  const drift = Math.abs(turn) > 0.48 && c.v > 55 && p.k * turn > 0.0015
  return { gas: true, turn, drift, brake: false, reset: false }
}
