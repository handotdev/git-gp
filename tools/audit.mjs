// Deterministic stress sweep for the route planner. Use the seed from
// a failure to run that one calendar again with "node tools/audit.mjs 1 SEED".
import { course, check, dailyTrack } from '../src/course.ts'
import { demo, rnd, DAY, iso } from '../src/calendar.ts'
import { Recorder } from '../src/replay.ts'
import { pilot } from '../src/drive.ts'
import assert from 'node:assert/strict'

const size = Number(process.argv[2] ?? 2048),
  first = Number(process.argv[3] ?? 1)
assert(Number.isSafeInteger(size) && size > 0 && Number.isSafeInteger(first) && first > 0)
const base = process.argv.includes('--daily') ? dailyTrack({ ...demo(), origin: 'github' }) : demo()
function calendar(seed) {
  const p = rnd(seed * 17 + 190)
  const gap = 14 + Math.round(327 * rnd(seed * 727))
  const from = Math.floor(p * 365)
  const counts = Array.from({ length: 365 }, (_, day) => {
    const q = rnd(seed * 271 + day * 53)
    const k = rnd(seed * 363 + day * 37)
    switch (seed % 11) {
      case 0:
        return day % (14 + (seed % 15)) === 0 ? 100 : 0
      case 1:
        return day < gap ? 0 : Math.round(q * 50)
      case 2:
        return (day + gap) % (17 + (seed % 14)) < 14 ? 0 : Math.ceil(k * 70)
      case 3:
        return q < 0.085 ? 2147483647 : 0
      case 4:
        return (day + seed) % 7 < 4 ? (q < 0.9 ? 1 : 10) : 0
      case 5:
        return day % 7 === 1 ? 10 : 0
      case 6:
        return day >= from && day <= from + gap ? 0 : k ** 3 > 0.4 ? Math.round(q * 50) : 0
      case 7:
        return day % 7 === seed % 7 ? 2147483647 : Math.ceil(q * 5)
      default:
        return k < p * p ? Math.ceil(q * q * 1200) : 0
    }
  })
  return { ...base, counts, start: iso(Date.UTC(2016, 11, 11) + seed * DAY) }
}

const results = []
let road = 0,
  corners = 0,
  hits = 0
for (let seed = first; seed < first + size; seed++) {
  const track = course(calendar(seed))
  const driver = new Recorder(track)
  const { car } = driver
  while (!car.finish && car.ticks < 20000) driver.step(pilot(car, track))
  const geometry = check(track)
  if (!geometry.valid || car.finish < 60000 || car.finish > 90000 || car.hits) {
    console.error({ seed, ms: car.finish, hits: car.hits, geometry })
    process.exitCode = 1
  }
  hits += car.hits
  let length = 0,
    longest = 0
  for (let i = 1; i < track.knots.length; i++) {
    const point = track.knots[i]
    const ds = point.s - track.knots[i - 1].s
    road += ds
    const curvature = Math.abs(point.k)
    length = curvature < 0.0018 ? length + ds : 0
    longest = Math.max(length, longest)
    if (curvature > 0.006) corners += ds
  }
  results.push({ ms: car.finish, turns: track.turns.length, longest })
}
function range(field) {
  const values = results.map((r) => r[field]).sort((a, b) => a - b)
  return { min: values[0], median: values[Math.floor(size / 2)], max: values.at(-1) }
}
console.log({
  calendars: size,
  first,
  hits,
  ms: range('ms'),
  turns: range('turns'),
  longestStraight: range('longest'),
  tightShare: corners / road,
})
