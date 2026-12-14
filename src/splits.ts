import { clamp } from './calendar.ts'
import { type Replay } from './replay.ts'

// Timing beams fall at the left edge of each month's first square.
// The opening and closing months can share a name but never a year.
// Round the absolute splits once so the sector differences, including
// a delayed launch and any time lost on resets, sum to the race margin.
export function sectors(run: Replay, rival?: Replay) {
  const track = run.track
  const { months, pad, days } = track.cal
  const starts = months.map((d, i) => (i === 0 ? 0 : track.distance((d.id + pad) / 7 - 0.5)))
  const span = (r: Replay, a: number, b: number) => Math.round(r.timeAt(b)) - Math.round(r.timeAt(a))
  const parts = months.map((day, i) => {
    const a = starts[i],
      b = starts[i + 1] ?? track.length
    const own = span(run, a, b)
    const peer = rival ? span(rival, a, b) : undefined
    const label = day.month + ' ' + day.date.slice(0, 4)
    const total = days.slice(day.id, months[i + 1]?.id).reduce((s, d) => s + d.n, 0)
    return {
      a,
      b,
      own,
      peer,
      label,
      total,
      delta: peer === undefined ? 0 : own - peer,
      peak: 0,
      hits: 0,
      boosts: 0,
    }
  })
  const boosts: number[] = [],
    contacts: number[] = []
  let i = 0,
    peak = 0
  // Use passage time rather than the instantaneous month under the car
  // if a recovery sends it back behind a previous split.
  for (const c of run.samples) {
    while (i + 1 < parts.length && c.s >= parts[i].b) i++
    parts[i].peak = Math.max(parts[i].peak, c.v)
    if (c.v > run.samples[peak].v) peak = c.ticks
    if (c.hits > contacts.length) {
      contacts.push(c.s)
      parts[i].hits++
    }
    if (c.boosts > boosts.length) {
      boosts.push(c.s)
      parts[i].boosts++
    }
  }
  const mostLost = parts.reduce((a, b) => (a.delta > b.delta ? a : b))
  const mostGained = parts.reduce((a, b) => (a.delta < b.delta ? a : b))
  const swing = mostLost.delta > 0 ? mostLost : mostGained
  const focus = rival && swing.delta !== 0 ? swing.a : (contacts[0] ?? run.samples[peak].s)
  function at(station: number) {
    const s = clamp(station, 0, track.length)
    const ms = run.timeAt(s)
    const other = rival?.timeAt(s)
    return {
      s,
      ms,
      other,
      day: track.dayAt(s),
      speed: run.frame(ms).v * 3.6,
      peer: rival && other !== undefined ? rival.frame(other).v * 3.6 : undefined,
    }
  }
  return { parts, boosts, contacts, focus, swing, at }
}
