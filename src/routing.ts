import { clamp, DAY, rnd, smooth, type Calendar } from './calendar.ts'

export type Week = { active: number; c: number; weight: number; hash: number }
export type Bay = { a: number; b: number }

// One lateral unit is a quarter of a contribution block. A state contains
// the control point at this week AND the slope arriving from last week.
// That makes a bend, its radius and the position of its apex measurable
// while we still have multiple streets to choose from.
const RANGE = 11,
  SPEED = 6,
  TURN = 7,
  V = 2 * SPEED + 1,
  STATES = (2 * RANGE + 1) * V
const key = (lane: number, speed: number) => (lane + RANGE) * V + speed + SPEED
const sq = (v: number) => v * v

// Each group of weeks nominates an approach to a cluster. Pass the busy
// weeks on different sides. A strong concentration early or late in each
// week shifts the approach toward that bank of the city.
function approaches(weeks: Week[], dateSeed: number) {
  const gates = []
  for (let i = 0; i < 12; i++) {
    const x = 4 + i * 4
    let code = 0,
      center = 0,
      peak = 0,
      weight = 0
    for (let j = -2; j <= 2; j++) {
      const q = weeks[x + j]
      const n = (1 + q.active + 0.32 * q.weight) * (j === 0 ? 1.5 : 1)
      center += n * q.c
      peak += n * j
      weight += n
      code = (Math.imul(code, 37) + Math.round(q.hash * 1e5)) | 0
    }
    // Rolling the grid one day can leave every interior week unchanged.
    // Vary the approach to each cluster while retaining its local weights.
    code ^= dateSeed
    const phase = rnd(code ^ 72429 ^ (i * 276))
    const side = (i % 2 ? -1 : 1) * (phase < 0.25 ? -1 : 1)
    const amplitude = 1.08 + 1.22 * rnd(code ^ 40311 ^ (i * 732))
    const z = clamp(clamp((0.77 * center) / weight, -0.68, 0.68) + side * amplitude, -2.55, 2.55)
    gates.push({
      x:
        x +
        (i === 0
          ? -0.15
          : i === 11
            ? 1.72
            : clamp((1.56 * peak) / weight + 3.63 * (rnd(code ^ 92 ^ (447 * i)) - 0.5), -1.51, 1.51)),
      z,
    })
  }
  const result = gates.slice()
  result.push({ x: 51.25, z: gates[11].z < 0 ? 1.5 : -1.5 })
  for (let i = 1; i < gates.length; i++) {
    const a = gates[i - 1],
      b = gates[i]
    if (a.z * b.z > 0) result.push({ x: (a.x + b.x) * 0.5, z: -Math.sign(a.z) * 1.34 })
  }
  return result
}

export function streets(cal: Calendar, weeks: Week[], bays: Bay[], block: number) {
  const dateSeed = cal.data.generator === 3 ? Date.parse(cal.data.start) / DAY : 0
  let marks = approaches(weeks, dateSeed)
  for (const g of marks)
    for (const b of bays) {
      if (g.x > b.a && g.x < b.b) g.x = g.x < 0.5 * (b.a + b.b) ? b.a : b.b
    }
  // At a string of short bays, plan a slalom around the islands instead of
  // letting goals on both shores cancel in the middle of the channel.
  const islands = []
  const shores = bays.slice().sort((a, b) => a.a - b.a)
  const close = (i: number) => i > 0 && i < shores.length && shores[i].a - shores[i - 1].b < 1.8
  for (let k = 1; k < bays.length; k++) {
    if (!close(k) || !(close(k - 1) || close(k + 1) || shores[k].b - shores[k - 1].a > 7)) continue
    const a = shores[k - 1],
      b = shores[k]
    const x = (a.b + b.a) * 0.5,
      w = Math.round(x),
      side = x < 7 ? 1 : Math.floor((x + 2) / 4) % 2 ? -1 : 1
    marks = marks.filter((g) => Math.abs(g.x - x) > 1.83)
    islands.push({ x, z: clamp(weeks[w].c, -0.62, 0.62) + side * (1.68 + 0.42 * rnd(w * 721)) })
  }
  marks.push(...islands)
  // Cubic B-spline evaluation at the centre of the week gives
  // z = lane + change / 6 and dz/dx = (incoming + outgoing) / 2.
  // Score the spline itself, rather than its control polygon.
  const costs = new Float32Array(53 * STATES * V)
  for (let i = 1; i <= 51; i++) {
    const cells = Array.from({ length: 7 }, (_, r) => {
      const n = cal.data.counts[i * 7 + r - cal.pad] || 0
      return n ? { pos: r - 3, weight: 1 + Math.min(1, Math.log1p(n) / 5) } : null
    }).filter((c) => c !== null)
    let bridge = 0
    for (const b of bays) bridge = Math.max(bridge, smooth(0.145, 0.73, Math.min(i - b.a, b.b - i)))
    const flex = islands.reduce(
      (m, g) => Math.max(m, smooth(2.2, 0.7, Math.abs(g.x - i))),
      smooth(3, 1, Math.min(i, 52 - i)),
    )
    const goals = marks.filter((g) => Math.abs(i - g.x) < 2.1)
    for (let j = -RANGE; j <= RANGE; j++) {
      for (let s = -SPEED; s <= SPEED; s++) {
        const id = key(j, s)
        for (
          let next = Math.max(-SPEED, s - TURN, -RANGE - j);
          next <= Math.min(SPEED, s + TURN, RANGE - j);
          next++
        ) {
          const bend = (next - s) / 4,
            z = j / 4 + bend / 6,
            slope = (s + next) / 8
          const scale = 1 / Math.sqrt(1 + sq(slope))
          // Protect the footprint of each block. A pass beside an active
          // day is preferable to a long detour through empty water.
          let penalty = 0
          for (const c of cells) {
            const dist = Math.abs(c.pos - z) * scale
            penalty +=
              c.weight *
              (68 * sq(Math.max(0, 0.49 - dist)) +
                721 * sq(Math.max(0, 0.35 - dist)) -
                0.16 * Math.max(0, 1 - Math.abs(dist - 0.56) * 2))
          }
          for (const g of goals)
            penalty += sq(z - g.z) * sq(1 - Math.abs(i - g.x) / 2.1) * 4.15 * (1 - 0.89 * bridge)
          penalty += sq(bend) * (0.417 + bridge * (59 - 48 * flex)) + sq(slope) * 0.5
          costs[(i * STATES + id) * V + next + SPEED] = penalty
        }
      }
    }
  }

  // A set of adjacent bridges can still line up. If the same heading
  // lasts more than seven blocks, propose a detour at the nearest bank.
  // Score the alternatives again with the original curvature constraints.
  let out = solve(costs)
  // Replanning can occasionally align a different street in a dense
  // neighbourhood. Try up to three windows before accepting the line.
  for (let pass = 0; pass < 3; pass++) {
    let retry = false
    for (let a = 0, b = 1; b <= 52; b++) {
      const slope = out[b] - out[b - 1]
      if (b < 52 && slope === out[b + 1] - out[b]) continue
      if ((b - a) * Math.hypot(1, slope) > 7.25) {
        let x = (a + b) / 2
        for (const bay of bays)
          if (x > bay.a && x < bay.b) {
            x = clamp(Math.abs(bay.a - x) < Math.abs(bay.b - x) ? bay.a : bay.b, a + 2, b - 2)
          }
        const line = out[a] + (x - a) * slope
        const goal = line < 0 ? 1.35 : -1.35
        for (let i = Math.ceil(x - 1.7); i < x + 1.7; i++) {
          const weight = (6 + 4 * pass) * sq(1 - Math.abs(i - x) / 1.7)
          for (let j = -RANGE; j <= RANGE; j++) {
            const extra = weight * sq(j / 4 - goal)
            const start = (i * STATES + key(j, -SPEED)) * V
            for (let k = start; k < start + V * V; k++) costs[k] += extra
          }
        }
        retry = true
      }
      a = b
    }
    if (!retry) break
    out = solve(costs)
  }
  return Array.from({ length: 59 }, (_, i) => block * out[clamp(i - 3, 0, 52)])
}

function solve(costs: Float32Array) {
  // Re-plan in overlapping sectors. The overlap lets a corner begin before
  // its apex is visible without letting a distant month steer the launch.
  const out = new Float64Array(54).fill(-0.5)
  const parent = new Int16Array(53 * STATES)
  let cost = new Float64Array(STATES),
    following = new Float64Array(STATES)
  let entry = key(-2, 0)
  for (let first = 1; first <= 51;) {
    const end = Math.min(51, first + 9)
    cost.fill(Infinity)
    cost[entry] = 0
    for (let i = first; i <= end; i++) {
      following.fill(Infinity)
      for (let id = 0; id < STATES; id++) {
        const path = cost[id]
        if (path === Infinity) continue
        const j = Math.floor(id / V) - RANGE,
          s = (id % V) - SPEED
        const remain = 51 - i
        const lo = Math.max(-SPEED, s - TURN, -RANGE - j, -TURN * remain)
        const hi = Math.min(SPEED, s + TURN, RANGE - j, TURN * remain)
        for (let next = lo; next <= hi; next++) {
          const to = key(j + next, next)
          const score = path + costs[(i * STATES + id) * V + next + SPEED]
          if (score < following[to]) {
            following[to] = score
            parent[i * STATES + to] = id
          }
        }
      }
      const prev = cost
      cost = following
      following = prev
    }
    let id = 0
    for (let k = 1; k < STATES; k++) if (cost[k] < cost[id]) id = k
    const keep = end === 51 ? end : first + 4
    for (let i = end; i >= first; i--) {
      if (i <= keep) out[i + 1] = (Math.floor(id / V) - RANGE) / 4
      if (i === keep) entry = id
      id = parent[i * STATES + id]
    }
    first = keep + 1
  }
  return out
}
