import { streets } from './routing.ts'
import { clamp, describe, mix, rnd, smooth, type Year, type Cell, type Calendar } from './calendar.ts'
export const GENERATOR = 2,
  DAILY_GENERATOR = 3,
  BLOCK = 88,
  HALF = 8.8,
  LIMIT = HALF - 1.14,
  STEPS = 48,
  STEP = BLOCK / STEPS
export const generation = (y: Year) => y.generator ?? GENERATOR
export const dailyTrack = (y: Year): Year => ({ ...y, generator: DAILY_GENERATOR })
export const START = -0.375,
  END = 52.375
export const X = (w: number) => (w - 26) * BLOCK
export const Z = (r: number) => (r - 3) * BLOCK
export const U = (x: number) => x / BLOCK + 26
export type Knot = {
  x: number
  y: number
  z: number
  s: number
  yaw: number
  bank: number
  grade: number
  k: number
}
export type Turn = {
  s: number
  start: number
  end: number
  k: number
  id: number
  label: string
  speed: number
}
export type Tower = { d: Cell; x: number; z: number; dx: number; dz: number; h: number; kind: number }
export type Crossing = { s: number; end: number; length: number; first: number }
const cache = (fn: (i: number) => number) => {
  const table = new Map<number, number>()
  return (i: number) => {
    if (!table.has(i)) table.set(i, fn(i))
    return table.get(i)!
  }
}
function spline(at: (w: number) => number, t: number) {
  const i = Math.floor(t),
    f = t - i,
    r = 1 - f
  return (
    (r ** 3 * at(i - 1) +
      (4 - 6 * f * f + 3 * f ** 3) * at(i) +
      (4 - 6 * r * r + 3 * r ** 3) * at(i + 1) +
      f ** 3 * at(i + 2)) /
    6
  )
}
function layout(cal: Calendar) {
  const stats = Array.from({ length: 53 }, (_, w) => {
    let weight = 0,
      moment = 0,
      active = 0,
      code = 0
    for (let r = 0; r < 7; r++) {
      let n = cal.data.counts[w * 7 + r - cal.pad] || 0,
        a = Math.log1p(n)
      weight += a
      moment += (r - 3) * a
      active += +!!n
      code = (Math.imul(31, code) + n) | 0
    }
    return { weight, c: moment / (weight + 2), active, hash: rnd(code) - 0.5 }
  })
  const weekly = (i: number) => stats[clamp(i, 0, 52)]
  // B-spline control vertices are tied to their own week. An open bay
  // owns a straight portion, even when the two surrounding weeks are busy.
  const bays = cal.gaps
    .filter((g) => g.length >= 14)
    .map((g) => {
      const a = (g.start + cal.pad) / 7 - 0.5,
        b = a + g.length / 7
      const mid = (a + b) / 2,
        span = Math.min(6.2, (b - a) * 0.86)
      return { a: mid - span / 2, b: mid + span / 2, ...g }
    })
  // Version 1 controls are retained for already shared replay links.
  const raw = cache((i) => {
    const { weight, c, active, hash } = weekly(i)
    const near = (weekly(i - 1).c + weekly(i + 1).c) * 0.5
    const pulse = clamp((active + weekly(i + 1).active + weekly(i - 1).active) / 10)
    const slalom = Math.sin(1.22 * i + 0.46 * Math.cos(i * 0.7) + 0.045 * weight + hash * 0.6)
    const tide = 80 * Math.sin(0.65 * i + 0.3)
    let z = mix(
      tide,
      38 * Math.sin(0.51 * i) + slalom * (34 + active * 3) + 25 * c + 14 * near + hash * 31,
      pulse,
    )
    for (const gap of bays) {
      const dist = Math.max(0, gap.a - i, i - gap.b)
      z *= smooth(0.45, 2.65, dist)
    }
    return (
      clamp(z, -151, 151) * smooth(1, 4.1, i) * smooth(52, 49, i) - BLOCK * 0.5 * (1 - smooth(1, 4.5, i))
    )
  })
  const lift = cache((i) => {
    const { weight, active } = weekly(i)
    return 7.5 + smooth(1, 4, i) * (Math.sin(i * 0.52) * 3 + Math.min(7, weight * 0.36) + active * 0.75)
  })
  const z =
    generation(cal.data) === 1
      ? Array.from({ length: 59 }, (_, i) => raw(i - 3))
      : streets(cal, stats, bays, BLOCK)
  let repairs = 0
  // The second derivative of a uniform cubic B-spline linearly interpolates
  // these second differences. Bounding them is conservative at every point.
  function fair(values: number[], cap: number) {
    for (let iter = 0; iter < 32; iter++) {
      let changed = false
      for (let i = 5; i < values.length - 1; i++) {
        const diff = values[i - 1] - 2 * values[i] + values[i + 1]
        if (Math.abs(diff) > cap + 0.00001) {
          values[i] += (diff - Math.sign(diff) * cap) * 0.5
          repairs++
          changed = true
        }
      }
      if (!changed) break
    }
  }
  fair(z, (cal.data.generator === 1 ? 0.01165 : 0.0201) * BLOCK ** 2)
  const heights = Array.from({ length: 59 }, (_, i) => lift(i - 3))
  // A cubic's vertical derivative is a convex combination of adjacent
  // first differences. Keep local grade under 11.35%, including weeks
  // with a jump directly from a blank calendar to saturated counts.
  for (let i = 1; i < heights.length; i++) {
    const d = heights[i] - heights[i - 1]
    if (Math.abs(d) > 0.1135 * BLOCK) {
      heights[i] = heights[i - 1] + Math.sign(d) * 0.1135 * BLOCK
      repairs++
    }
  }
  const pos = (w: number) => spline((i) => z[clamp(i + 3, 0, 58)], w)
  const elevation = (w: number) => spline((i) => heights[clamp(i + 3, 0, 58)], w)
  const knots: Knot[] = []
  let s = 0
  for (let i = 0; i <= (END - START) * STEPS; i++) {
    const w = START + i / STEPS,
      x = X(w),
      y = elevation(w),
      z = pos(w),
      prev = knots[i - 1]
    if (prev) s += Math.hypot(x - prev.x, y - prev.y, z - prev.z)
    const h = 0.002,
      dz = (pos(w + h) - pos(w - h)) / (2 * h * BLOCK),
      yaw = Math.atan(dz)
    const grade = (elevation(w + h) - elevation(w - h)) / (2 * h * BLOCK * Math.hypot(1, dz))
    const k = (pos(w + h) + pos(w - h) - 2 * z) / ((h * BLOCK) ** 2 * (1 + dz * dz) ** 1.5)
    knots.push({ s, x, y, z, yaw, k, grade, bank: 0 })
  }
  const get = (i: number) => knots[clamp(i, 0, knots.length - 1)]
  for (const [i, p] of knots.entries()) {
    p.bank = -clamp(
      (get(i - 12).k + get(i - 6).k * 2 + 3 * p.k + 2 * get(i + 6).k + get(i + 12).k) * 1.75,
      -0.119,
      0.119,
    )
  }
  return { knots, length: s, repairs, bays }
}
export function offset(p: Knot, right = 0, up = 0, forward = 0) {
  return {
    x: p.x - Math.sin(p.yaw) * right + Math.cos(p.yaw) * forward,
    y: p.y + p.bank * right + up + forward * p.grade,
    z: p.z + Math.cos(p.yaw) * right + Math.sin(p.yaw) * forward,
  }
}
function between(p: Knot, q: Knot, t: number) {
  return {
    x: mix(p.x, q.x, t),
    y: mix(p.y, q.y, t),
    z: mix(p.z, q.z, t),
    s: mix(p.s, q.s, t),
    yaw: mix(p.yaw, q.yaw, t),
    bank: mix(p.bank, q.bank, t),
    grade: mix(p.grade, q.grade, t),
    k: mix(p.k, q.k, t),
  }
}
export function course(data: Year) {
  const cal = describe(data)
  const { knots, length, repairs, bays } = layout(cal)
  const at = (s: number): Knot => {
    if (s <= 0 || s >= length) {
      const p = knots[s <= 0 ? 0 : knots.length - 1]
      return { ...p, ...offset(p, 0, 0, s - p.s), s }
    }
    let lo = 0,
      hi = knots.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (knots[mid].s > s) hi = mid
      else lo = mid
    }
    const a = knots[lo],
      b = knots[hi]
    return between(a, b, (s - a.s) / (b.s - a.s))
  }
  const distance = (w: number) => {
    let f = clamp((w - START) * STEPS, 0, knots.length - 1),
      i = Math.floor(f)
    return mix(knots[i].s, knots[Math.min(i + 1, knots.length - 1)].s, f - i)
  }
  // Sampling a month boundary via distance() and then at() can land a
  // few ulps short of midnight. Stabilise the exact edge for replay seeks.
  const dayAt = (s: number) => cal.days[clamp(Math.floor((U(at(s).x) + 0.5) * 7 - cal.pad + 1e-9), 0, 364)]
  const dayS = (id: number) => distance((id + cal.pad + 0.5) / 7 - 0.5)
  const crossings: Crossing[] = bays.map((g) => ({
    s: distance(g.a),
    end: distance(g.b),
    length: g.length,
    first: g.start,
  }))
  const turns: Turn[] = []
  let a = 0,
    peak = 0
  for (let i = 1; i < knots.length; i++) {
    // Two bends in the same direction can be separated by a straight
    // without ever changing curvature sign. Give each apex its own board.
    const k = Math.abs(knots[i].k)
    const betweenBends =
      data.generator === DAILY_GENERATOR &&
      k < 0.0001 &&
      k < Math.abs(knots[i - 1].k) &&
      i + 1 < knots.length &&
      k <= Math.abs(knots[i + 1].k)
    if (betweenBends || knots[i].k * knots[i - 1].k <= 0 || i === knots.length - 1) {
      const p = knots[peak]
      const sweep = Math.abs(knots[i].yaw - knots[a].yaw)
      // Tiny corrections along a street don't need a numbered turn.
      if (Math.abs(p.k) > 0.002 && knots[i].s - knots[a].s > 36 && (data.generator === 1 || sweep > 0.33)) {
        turns.push({
          id: turns.length + 1,
          s: p.s,
          k: p.k,
          start: knots[a].s,
          end: knots[i].s,
          label: dayAt(p.s).label,
          // Sustained changes of heading need more margin than a short kink
          // with the same radius. This is advice, never a vehicle speed cap.
          speed: clamp(Math.sqrt((50 + 8.5 * smooth(1.5, 0.6, sweep)) / Math.abs(p.k)), 47, 87),
        })
      }
      a = i
      peak = i
    }
    if (Math.abs(knots[i].k) > Math.abs(knots[peak].k)) peak = i
  }
  // Subdivide a parcel into a raised tower and waterfront terrace. Choose
  // the largest rectangle which leaves the full swept road envelope clear.
  const towers: Tower[] = cal.days
    .filter((d) => d.n)
    .map((d) => {
      const cx = X(d.w),
        cz = Z(d.r),
        size = BLOCK * (0.34 + rnd(667 * d.id) * 0.048)
      const nearby = knots.slice(Math.max(0, (d.w - START) * STEPS - 32), (d.w - START) * STEPS + 33)
      let best = 0,
        x = cx,
        z = cz,
        dx = size,
        dz = size
      const radius = 15
      for (let li = 0; li <= 6; li++)
        for (let ri = 0; ri <= 6 - li; ri++) {
          const l = cx - size + li * size * 0.24,
            r = cx + size - ri * size * 0.24
          if ((r - l) * 2 * size <= best) continue
          let top = cz + size,
            bottom = cz - size
          for (const p of nearby) {
            const a = Math.max(l - p.x, p.x - r, 0)
            if (a >= radius) continue
            let b = Math.sqrt(radius * radius - a * a)
            top = Math.min(top, p.z - b)
            bottom = Math.max(bottom, p.z + b)
          }
          for (const [t, b] of [
            [cz - size, top],
            [bottom, cz + size],
          ]) {
            const score = (r - l) * (b - t)
            if (score > best && b - t > 8) {
              best = score
              x = (l + r) * 0.5
              z = (t + b) * 0.5
              dx = (r - l) * 0.5
              dz = (b - t) * 0.5
            }
          }
        }
      if (!best) throw Error('No safe tower setback')
      const h = 16 + Math.min(133, Math.log1p(d.n) * 22 + d.level * 6) + (d.id === cal.peak ? 34 : 0)
      return { d, x, z, dx, dz, h, kind: Math.floor(rnd(2037 + d.id * 37) * 5) }
    })
  return { cal, knots, length, at, turns, dayAt, dayS, distance, crossings, towers, repairs }
}
export type Course = ReturnType<typeof course>
export function check(track: Course) {
  let curvature = 0,
    grade = 0,
    bank = 0,
    clearance = Infinity,
    width = Infinity
  for (let [i, p] of track.knots.entries()) {
    curvature = Math.max(curvature, Math.abs(p.k))
    grade = Math.max(grade, Math.abs(p.grade))
    bank = Math.max(bank, Math.abs(p.bank))
    const l = offset(p, -HALF),
      r = offset(p, HALF)
    width = Math.min(width, Math.hypot(l.x - r.x, l.z - r.z))
    if (i > 0 && !(p.s > track.knots[i - 1].s)) throw Error('Non-monotonic route')
    for (const b of track.towers) {
      const a = Math.abs(p.x - b.x) - b.dx
      if (a > clearance) continue
      clearance = Math.min(clearance, Math.hypot(Math.max(0, a), Math.max(0, Math.abs(p.z - b.z) - b.dz)))
    }
  }
  const spawn = track.at(0),
    valid =
      width >= 17.59 &&
      curvature <= (track.cal.data.generator === 1 ? 0.012 : 0.0202) &&
      grade <= 0.115 &&
      bank <= 0.12 &&
      clearance > 14 &&
      Math.abs(spawn.k) < 0.001
  return { curvature, grade, bank, clearance, width, valid }
}
