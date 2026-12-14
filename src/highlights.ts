import { clamp } from './calendar.ts'
import { msAt, type Replay } from './replay.ts'

// Search first passages only. In a run with checkpoint recovery there may
// be more than one visit to an apex. A reaction delay is cut from the
// launch shot, never from official elapsed time or the actual result.
export function editPlan(hero: Replay, rival?: Replay) {
  const t = hero.track,
    finish = hero.result.finish / 1000
  const at = (s: number) => hero.timeAt(clamp(s, 0, t.length)) / 1000
  const launch = Math.max(0, msAt(hero.samples.find((s) => s.v > 0.75) ?? hero.samples[0]) / 1000 - 0.067)
  const mid = t.crossings.find((b) => b.s > t.length * 0.16 && b.s < t.length * 0.85)
  const centre = mid?.s ?? t.length * 0.51
  function select(low: number, high: number, focus: number, category: 'action' | 'duel' | 'flyby') {
    let max = -Infinity,
      time = at(focus)
    for (let i = 0; i < hero.splits.length; i += 9) {
      const c = hero.splits[i],
        s = c.s
      if (s < low || s > high) continue
      const rivalTime = rival?.timeAt(s) ?? Infinity
      const gap = msAt(c) - rivalTime,
        relative = Math.abs(gap)
      const fall = Math.abs(s - focus) / Math.max(120, high - low)
      const turn = Math.abs(t.at(s).k) * 86,
        slip = Math.abs(c.slip)
      let score = c.v * 0.032 - fall * 1.9 - (c.hit ? 1.9 : 0)
      if (category === 'duel') {
        const pass =
          rival && rival.gap(hero.frame(msAt(c) - 340)) > 0 && rival.gap(hero.frame(msAt(c) + 340)) < 0
        score += 3.25 * Math.exp(-relative / 145) + (pass ? 2 : 0) + (c.boost ? 0.47 : 0)
      } else if (category === 'action') score += turn * 2 + slip * 1.7 + (c.charge ? 0.51 : 0)
      else score -= turn * 2
      if (score > max) {
        max = score
        time = msAt(c) / 1000
      }
    }
    return time
  }
  const streak = t.cal.streak
  const start = streak?.length >= 8 ? t.dayS(streak.start) : 0
  const turn =
    start > 230 && start < centre - 345
      ? at(start) - 0.7
      : select(154, Math.min(t.length * 0.33, centre - 324), t.length * 0.22, 'action') - 0.711
  const pass = select(Math.max(centre - 668, 377), centre + 42, centre - 104, 'duel') - 0.929
  const flyby = mid
    ? at(mid.s + (mid.end - mid.s) * 0.161)
    : select(centre + 77, centre + 850, centre + 310, 'flyby') - 0.91
  const close =
    select(Math.min(centre + 550, t.length - 575), t.length - 195, t.length * 0.86, 'action') - 0.443
  return {
    launch,
    turn: clamp(turn, launch + 1.65, finish - 7),
    pass: clamp(pass, launch + 4, finish - 5.4),
    flyby: clamp(flyby, launch + 6, finish - 3.6),
    close: clamp(close, launch + 7.8, finish - 2.71),
    bay: mid,
  }
}
