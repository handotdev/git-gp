import { clamp, mix, smooth } from './calendar.ts'
import { offset, type Course } from './course.ts'
import {
  bodyYaw,
  crossLine,
  DT,
  GRID_BACK,
  HANDLING,
  HZ,
  railLimit,
  REVERSE_SPEED,
  start,
  tick,
  type Car,
  type Input,
} from './drive.ts'

// Metres in the GLB's coordinate frame. The front wing projects a little
// farther from the origin than the tail and the tyres are the widest part.
const LENGTH = 2.6,
  WIDTH = 1.145,
  CENTER = 0.05,
  INERTIA = 3.05
export const GRID_SIDE = 1.92
export type Seat = 0 | 1
export type Two<T> = [T, T]
export type Touch = { tick: number; s: number; u: number; strength: number; side: number; scrub: number }
export type Match = { cars: Two<Car>; tick: number; touch: Touch | null; rub: number }
export function grid(round = 0): Match {
  const u = round % 2 ? GRID_SIDE : -GRID_SIDE
  return {
    cars: [
      { ...start(), u },
      { ...start(), u: -u },
    ],
    tick: 0,
    touch: null,
    rub: 0,
  }
}
type Pose = { s: number; u: number; yaw: number }
function body(track: Course, pose: Pose) {
  const p = track.at(pose.s)
  const a = p.yaw + pose.yaw
  const x = Math.cos(a),
    z = Math.sin(a)
  const pos = offset(p, pose.u)
  return {
    x,
    z,
    px: pos.x + center(x),
    pz: pos.z + center(z),
    fx: Math.cos(p.yaw),
    fz: Math.sin(p.yaw),
    scale: 1 / (1 - p.k * pose.u),
    s: pose.s,
    u: pose.u,
  }
}
const center = (v: number) => v * CENTER
type Body = ReturnType<typeof body>
const now = (c: Car): Pose => ({ s: c.s, u: c.u, yaw: bodyYaw(c) })
function radius(b: Body, x: number, z: number) {
  return LENGTH * Math.abs(x * b.x + z * b.z) + WIDTH * Math.abs(z * b.x - x * b.z)
}

// Separating axes of both cars in one world-space road tangent plane.
// Positive depth means penetration. There is no padded proximity force.
function intersect(a: Body, b: Body) {
  const dx = b.px - a.px,
    dz = b.pz - a.pz
  let depth = Infinity,
    nx = 0,
    nz = 0,
    ref = 0
  for (let i = 0; i < 4; i++) {
    const axis = i < 2 ? a : b
    const x = i & 1 ? -axis.z : axis.x,
      z = i & 1 ? axis.x : axis.z
    const span = dx * x + dz * z
    const d = radius(a, x, z) + radius(b, x, z) - Math.abs(span)
    if (d <= 0) return
    if (d < depth) {
      depth = d
      const sign = span < 0 ? -1 : 1
      nx = sign * x
      nz = sign * z
      ref = i
    }
  }
  // Clip the incident edge against the reference face. On a square hit
  // use the shared patch centre instead of spuriously catching a corner.
  const face = ref < 2 ? a : b,
    inc = ref < 2 ? b : a
  const sign = ref < 2 ? 1 : -1,
    tx = -nz,
    tz = nx
  const half = ref & 1 ? LENGTH : WIDTH
  const f = nx * inc.x + nz * inc.z,
    r = nz * inc.x - nx * inc.z
  const forward = Math.abs(f) > Math.abs(r)
  const normal = sign * Math.sign(forward ? f : r) * (forward ? LENGTH : WIDTH)
  const extent = forward ? WIDTH : LENGTH
  const plane = ref & 1 ? WIDTH : LENGTH
  const offset = (inc.px - face.px) * tx + (inc.pz - face.pz) * tz - normal * (forward ? -r : f)
  const tangent = forward ? f : -r
  const lo = Math.max(-half, offset - Math.abs(tangent) * extent)
  const hi = Math.min(half, offset + Math.abs(tangent) * extent)
  const tilt = sign * (forward ? r : f) * tangent
  const along = clamp(
    mix((lo + hi) * 0.5, tilt < 0 ? hi : lo, smooth(0.012, 0.075, Math.abs(tilt))),
    -half,
    half,
  )
  const x = face.px + nx * (plane - depth * 0.5) * sign + tx * along
  const z = face.pz + nz * (plane - depth * 0.5) * sign + tz * along
  return { depth, nx, nz, x, z }
}

export function penetration(t: Course, a: Car, b: Car) {
  if (Math.abs(a.s - b.s) > 8) return 0
  return intersect(body(t, now(a)), body(t, now(b)))?.depth ?? 0
}

export function energy(c: Car) {
  return c.v * c.v + INERTIA * c.spin * c.spin
}
function velocity(c: Car, b: Body) {
  const long = Math.sign(c.v) * Math.sqrt(Math.max(0, c.v * c.v - c.side * c.side))
  return { x: b.fx * long - b.fz * c.side, z: b.fz * long + b.fx * c.side }
}
function setVelocity(c: Car, b: Body, x: number, z: number, spin: number, force: number) {
  // Change linear momentum now and let the tyre spring rotate the body
  // over the following ticks. Steering input never passes through a filter
  // belonging to the collision.
  const heading = bodyYaw(c)
  const forward = b.fx * x + b.fz * z
  const speed = Math.hypot(x, z)
  const capped = Math.min(forward < 0 ? REVERSE_SPEED : 87, speed)
  c.side = (b.fx * z - b.fz * x) * (capped / Math.max(0.00001, speed))
  const v = forward < 0 ? -capped : capped
  c.accel = clamp(c.accel + (v - c.v) * 6, -85, 72)
  c.v = v
  c.spin = clamp(spin, -3.2, 3.2)
  if (force > 0.16) {
    c.bump = 0.48
    c.yawOffset = 0
    c.yawOffset = heading - bodyYaw(c)
  }
  if (force > 3.8) {
    c.boost = c.charge = c.chargeDirection = c.chargeUntil = 0
    c.clean = 0
  }
}
type Contact = NonNullable<ReturnType<typeof intersect>>
function impulse(cars: Two<Car>, a: Body, b: Body, h: Contact, angular: Two<number>) {
  const [one, two] = cars,
    { nx, nz, x, z } = h
  const ax = x - a.px + center(a.x),
    az = z - a.pz + center(a.z)
  const bx = x - b.px + center(b.x),
    bz = z - b.pz + center(b.z)
  const va = velocity(one, a),
    vb = velocity(two, b)
  const dx = vb.x - va.x + az * angular[0] - bz * angular[1]
  const dz = vb.z - va.z - ax * angular[0] + bx * angular[1]
  const approach = -(dx * nx + dz * nz)
  if (approach <= 0) return
  const armA = ax * nz - az * nx,
    armB = bx * nz - bz * nx
  const bounce = 0.18 * smooth(0.25, 7, approach)
  const load = ((1 + bounce) * approach) / (2 + (armA * armA + armB * armB) / INERTIA)
  const tangentA = ax * nx + az * nz,
    tangentB = bx * nx + bz * nz
  const slip = dz * nx - dx * nz
  const drag = clamp(
    -slip / (2 + (tangentA * tangentA + tangentB * tangentB) / INERTIA),
    -0.18 * load,
    0.18 * load,
  )
  const px = nx * load - nz * drag,
    pz = nz * load + nx * drag
  const before = energy(one) + energy(two)
  setVelocity(one, a, va.x - px, va.z - pz, one.spin - (armA * load + tangentA * drag) / INERTIA, load)
  setVelocity(two, b, vb.x + px, vb.z + pz, two.spin + (armB * load + tangentB * drag) / INERTIA, load)
  // Prescribed steering and curvature can do work at a corner of the
  // footprint. Never let that work create kinetic energy on repeated rubs.
  const after = energy(one) + energy(two)
  if (after > before && after > 0) {
    const ratio = Math.sqrt(before / after)
    for (const c of cars) {
      c.v *= ratio
      c.side *= ratio
      c.spin *= ratio
    }
  }
  return { strength: load, scrub: Math.min(Math.abs(slip), load * 8) }
}

// A rail supports load from a pinned car in the same step as the car
// impulse. Keep tangential motion, dissipate the outward component.
function constrain(c: Car) {
  const bound = railLimit(bodyYaw(c))
  const sign = Math.sign(c.u)
  if (Math.abs(c.u) >= bound - 1e-5) {
    c.u = sign * Math.min(bound, Math.abs(c.u))
    if (sign * c.side > 0) {
      const along = Math.sqrt(Math.max(0, c.v * c.v - c.side * c.side))
      const v = Math.max(0, along - Math.abs(c.side) * 0.14)
      c.v = Math.sign(c.v) * v
      c.side = 0
      c.onRail = true
      c.boost = c.charge = c.clean = 0
      c.u = sign * Math.min(Math.abs(c.u), railLimit(bodyYaw(c)))
    }
  }
  if (c.s < GRID_BACK) {
    c.s = GRID_BACK
    if (c.v < 0) c.v = c.side = 0
  }
}
function shift(c: Car, b: Body, x: number, z: number) {
  c.s += (b.fx * x + b.fz * z) * b.scale
  c.u += b.fx * z - b.fz * x
  constrain(c)
}

// Swept, adaptive substeps only inside the close-pass envelope. Account for
// rotation as well as relative translation. In free air the exact same 120 Hz
// integrator as the solo car runs once, independent of display frequency.
function collide(track: Course, m: Match, startA: Pose, startB: Pose) {
  const [one, two] = m.cars
  const endA = now(one),
    endB = now(two)
  const motion =
    Math.abs(endA.s - startA.s - (endB.s - startB.s)) +
    Math.abs(endA.u - startA.u - (endB.u - startB.u)) +
    2.9 * (Math.abs(endA.yaw - startA.yaw) + Math.abs(endB.yaw - startB.yaw))
  const steps = clamp(Math.ceil(motion / 0.09), 1, 24)
  const sample = (p: Pose, q: Pose, t: number) =>
    body(track, { s: mix(p.s, q.s, t), u: mix(p.u, q.u, t), yaw: mix(p.yaw, q.yaw, t) })
  for (let i = 1; i <= steps; i++) {
    const f = i / steps
    const a = sample(startA, endA, f),
      b = sample(startB, endB, f)
    const h = intersect(a, b)
    if (!h) continue
    const va = velocity(one, a),
      vb = velocity(two, b)
    const angular = (c: Car, p: Pose, q: Pose) =>
      clamp((q.yaw - p.yaw + (track.at(q.s).yaw - track.at(p.s).yaw)) * HZ, c.spin - 3, c.spin + 3)
    const push = impulse(m.cars, a, b, h, [angular(one, startA, endA), angular(two, startB, endB)])
    if (push) {
      const va2 = velocity(one, a),
        vb2 = velocity(two, b)
      const dt = DT * (1 - f)
      shift(one, a, (va2.x - va.x) * dt, (va2.z - va.z) * dt)
      shift(two, b, (vb2.x - vb.x) * dt, (vb2.z - vb.z) * dt)
      if (push.strength > 0.035) m.rub = 1
      if (
        push.strength > 0.23 &&
        (!m.touch || m.tick - m.touch.tick > 16 || push.strength > m.touch.strength * 1.8)
      ) {
        m.touch = {
          ...push,
          tick: m.tick,
          s: a.s + ((h.x - a.px) * a.fx + (h.z - a.pz) * a.fz) * a.scale,
          u: a.u + (h.z - a.pz) * a.fx - (h.x - a.px) * a.fz,
          side: h.nz * a.fx - h.nx * a.fz,
        }
      }
    }
    // Resolve the joint constraints. Alternate projections converge even
    // with a car backed into the very end of the apron beside a barrier.
    for (let k = 0; k < 16; k++) {
      const c = body(track, now(one)),
        d = body(track, now(two))
      const hit = intersect(c, d)
      if (!hit || hit.depth < 0.00001) break
      const x = (hit.depth + 0.00002) * hit.nx * 0.5,
        z = (hit.depth + 0.00002) * hit.nz * 0.5
      shift(one, c, -x, -z)
      shift(two, d, x, z)
    }
    return
  }
}

export function stepPair(m: Match, t: Course, input: Two<Input>, contact = true) {
  const [a, b] = m.cars
  const oldA = now(a),
    oldB = now(b)
  m.tick++
  m.rub = Math.max(0, m.rub - DT * 7)
  // During the short recovery window the front tyres regain grip along
  // the displaced nose. Turn some forward speed into lateral slip, so
  // catching a quarter hit actually changes the line.
  for (const seat of [0, 1] as const) {
    const c = m.cars[seat]
    if (!c.bump || c.finish) continue
    c.bump = input[seat].reset ? 0 : Math.max(0, c.bump - DT)
    const pull = clamp(c.yawOffset, -0.24, 0.24) * c.v * DT * 2.75 * smooth(0, 0.38, c.bump)
    c.side = clamp(c.side + pull, -Math.abs(c.v), Math.abs(c.v))
  }
  tick(a, t, input[0], HANDLING, true)
  tick(b, t, input[1], HANDLING, true)
  if (!a.finish) constrain(a)
  if (!b.finish) constrain(b)
  if (contact && !a.finish && !b.finish && Math.abs(a.s - b.s) < 8) {
    if (input[0].reset || input[1].reset) {
      if (input[0].reset && input[1].reset) {
        a.u = -GRID_SIDE
        b.u = GRID_SIDE
      } else {
        const reset = input[0].reset ? a : b,
          other = reset === a ? b : a
        reset.u = other.u >= 0 ? -4.2 : 4.2
        if (penetration(t, reset, other) > 0) reset.s = Math.max(GRID_BACK, reset.s - 9)
      }
    } else collide(t, m, oldA, oldB)
  }
  crossLine(a, t, oldA.s)
  crossLine(b, t, oldB.s)
}
