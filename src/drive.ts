import { clamp, mix, smooth } from './calendar.ts'
import { LIMIT, type Course, type Turn } from './course.ts'
export const HZ = 120,
  DT = 1 / HZ,
  MAX_TICKS = HZ * 600
// Keep a few car lengths of paved starting grid available for backing up.
export const GRID_BACK = -36
export const REVERSE_SPEED = 11.5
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
    chargedAt: -200,
    boost: 0,
    clean: 0,
    hit: 0,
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
export type Car = ReturnType<typeof start>
// A reversing car still faces down the course. Steering now carries the
// rear wheels toward the requested side while the nose swings away.
export function bodyYaw(c: Pick<Car, 'v' | 'side' | 'slip'>) {
  return Math.atan2(c.side * clamp(c.v * 0.5, -1, 1), Math.abs(c.v) + 3) + 0.27 * c.slip
}
export function tick(c: Car, t: Course, input: Input, allowReverse = true) {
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
  let force = lateral * grip - pull - c.side * damping - edge * Math.sign(c.u) * 6
  // On a clean run the outer kerb helps catch a slide. Take the energy
  // out of outward motion only, so lifting or countersteering still works.
  // No help when coasting hands-off or scraping a rail. A frozen v1 ghost
  // and its challenger both retain the original dynamics.
  if (edge && !classic) {
    const side = Math.sign(c.u)
    const catchSlide = smooth(0.42, 0.95, c.clean) * smooth(0.02, 0.45, Math.abs(c.turn) + drift)
    force -=
      side *
      edge *
      catchSlide *
      (1 - 0.95 * smooth(49, 78, Math.abs(demand))) *
      (22 + 4.2 * Math.max(0, c.side * side))
  }
  c.side += force * dt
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
  const backing = input.brake && !input.gas && v <= 0 && allowReverse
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
  if (Math.abs(c.u) > LIMIT) {
    if (!c.hit) {
      c.v *= classic ? 0.79 : 0.65
      c.hits++
    }
    c.hit = 0.46
    c.u = Math.sign(c.u) * (LIMIT - 0.02)
    c.side = -Math.sign(c.u) * Math.max(3.5, Math.abs(c.side) * 0.54)
    c.boost = 0
    c.charge = 0
    c.clean = 0
    c.v = Math.sign(c.v) * Math.max(0, Math.abs(c.v) - 14 * dt)
  }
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
  // Convert tyre path length to centreline station, taking the inside line
  // seriously. Past a rail only the lost speed and elapsed time carry on.
  const rate = Math.sqrt(Math.max(0, c.v * c.v - c.side * c.side)) / (1 - c.u * p.k)
  c.s = Math.max(GRID_BACK, c.s + Math.sign(c.v) * rate * dt)
  c.dist += c.v * dt
  c.peak = Math.max(c.peak, c.v)
  // Recovery must never become a forward shortcut after backing over a beam.
  if (c.s < c.safe) c.safe = Math.max(0, Math.floor(c.s / 90) * 90)
  if (c.s < t.length && c.s >= c.safe + 90 && Math.abs(c.u) < 5.9 && c.clean > 0.65)
    c.safe = Math.floor(c.s / 90) * 90
  if (c.s >= t.length) {
    c.finish = Math.round(1000 * dt * (c.ticks - 1 + (t.length - old) / (c.s - old)))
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
