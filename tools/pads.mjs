import { course } from '../src/course.ts'
import { demo, clamp } from '../src/calendar.ts'
import { start, tick, pilot, idle } from '../src/drive.ts'
export function human(t, c, style, drift = true, delay = 0) {
  // Keyboard player looks ahead at the exit and makes discrete corrections.
  const yaw = t.at(c.s + c.v * 0.37).k
  const at = t.at(c.s + c.v * 0.16)
  const lane = clamp(yaw * 510, -4.15, 4.15) * style
  let k = at.k * c.v * c.v
  let want = (lane - c.u) * 3.7 - 0.68 * c.side + 0.56 * k
  return {
    ...idle(),
    gas: true,
    turn: Math.abs(want) > 8 ? Math.sign(want) : 0,
    drift: drift && Math.abs(k) > 18,
  }
}
for (let i = 0; i < 3; i++) {
  let t = course(demo(i))
  let results = []
  for (const name of [
    'no steer',
    'mash',
    'stay outside',
    'central',
    'inside',
    'keyboard',
    'late',
    'analog',
    'pro',
    'pro no drift',
  ]) {
    let c = start(),
      z = 0,
      input = idle(),
      b = 0
    for (let j = 0; !c.finish && j < 36000; j++) {
      if (j % (name === 'late' ? 60 : 25) === 0)
        switch (name) {
          case 'no steer':
            input = { ...idle(), gas: true }
            break
          case 'mash':
            input = { ...idle(), gas: true, drift: true, turn: -1 }
            break
          case 'stay outside':
            input = human(t, c, -1, false)
            break
          case 'central':
            input = human(t, c, 0, false)
            break
          case 'inside':
            input = human(t, c, 1, false)
            break
          default:
            input = human(t, c, 1)
        }
      if (name.startsWith('pro') || name === 'analog') {
        input = pilot(c, t)
        if (name === 'analog') input.turn = Math.round(input.turn * 7) / 7
        if (name === 'pro no drift') input.drift = false
      }
      tick(c, t, input)
      z = Math.max(z, Math.abs(c.u))
      if (c.boost) b++
    }
    results.push({
      name,
      time: c.finish,
      hits: c.hits,
      boost: c.boosts,
      boosted: Math.round((b / c.ticks) * 100),
      peak: Math.round(c.peak * 3.6),
      z: z.toFixed(1),
      m: Math.round(c.dist),
    })
  }
  console.table(results)
}
