import type { Course } from './course.ts'
import { pilot, start, tick, time, HZ } from './drive.ts'
import { code, keys } from './replay.ts'

type Mark = { name: string; ms: number }
const targets = new WeakMap<Course, Mark[]>()

// A calendar full of chicanes should have a different target from a fast
// coastal route of equal length. Run one qualifying lap through the same
// quantised inputs a player can record. It never becomes a player or ghost.
function qualify(track: Course) {
  const car = start()
  while (!car.finish && car.ticks < HZ * 150) {
    tick(car, track, keys(code(pilot(car, track))))
  }
  const line = (name: string, allowance: number) => ({
    name,
    ms: 500 * Math.ceil((car.finish * allowance) / 500),
  })
  const marks = car.finish ? [line('Gold', 1.012), line('Silver', 1.085), line('Bronze', 1.2)] : []
  targets.set(track, marks)
  return marks
}

export function pace(track: Course, ms = Infinity) {
  const marks = targets.get(track) ?? qualify(track)
  const better = marks.findIndex((m) => ms <= m.ms)
  const earned = marks[better]
  const next = better < 0 ? marks.at(-1) : marks[better - 1]
  const target = next
    ? next.name.toUpperCase() + ' ' + time(next.ms)
    : Number.isFinite(ms)
      ? 'BEST ' + time(ms)
      : undefined
  return { earned, next, target }
}
