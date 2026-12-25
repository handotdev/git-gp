// Only an external browser driver uses these. Change actual keys based on
// ordinary received positions. No writes to game memory or the socket.
import { clamp, demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { BOOST_CHARGE, brakeMargin } from '../src/drive.ts'
import { simulate, unpackMatch } from '../src/race.ts'

export const road = course(demo())
// After a short move towards the other lane, a few hundredths of a
// second on the wheel decide whether we pass cleanly. Measure the
// clearance on each run since these are real keyboard events.
function thread(brush) {
  return [
    [
      [0, 'w'],
      [350, 'wd'],
      [651, 'w'],
      [1160, 's'],
      [1455, 'w'],
      ...(brush
        ? [
            [2070, 'wd'],
            [2160, 'w'],
          ]
        : []),
      [2650, 'wa'],
      [2770, 'w'],
    ],
    [
      [0, ''],
      [365, 'w'],
      [3730, 's'],
      [4190, 'w'],
    ],
  ]
}
export const opening = {
  // Steer together, separate, then come back together before a held
  // first confirmation is released. Both throttles stay down.
  double: ['d', 'a'].map((toward, seat) => [
    [0, 'w'],
    [1190, 'w' + toward],
    [1433, seat ? 'wd' : 'wa'],
    [1575, 'w' + toward],
    [1775, 'w'],
  ]),
  thread: thread(false),
  brush: thread(true),
  // A traffic-free pass, then the red car moves behind the blue. The lead
  // driver taps the brake just short of turn one. Both turn in afterwards.
  quarter: [
    [
      [0, 'w'],
      [1160, 's'],
      [1455, 'w'],
      [3220, 'wd'],
      [3510, 'wa'],
      [3630, 'w'],
    ],
    [
      [0, ''],
      [365, 'w'],
      [3730, 's'],
      [4190, 'w'],
    ],
  ],
  // Same line and braking points as quarter, except the following car
  // stays alongside. Full-length clearance in both directions.
  clear: [
    [
      [0, 'w'],
      [1160, 's'],
      [1455, 'w'],
    ],
    [
      [0, ''],
      [365, 'w'],
      [3730, 's'],
      [4190, 'w'],
    ],
  ],
  rub: [
    [
      [0, 'w'],
      [1190, 'wd'],
      [1690, 'wa'],
      [1920, 'w'],
    ],
    [
      [0, 'w'],
      [1190, 'wa'],
      [1690, 'wd'],
      [1920, 'w'],
    ],
  ],
}
function action(c, side, rival, options) {
  const gap = c.s - rival.s
  const v = c.v
  const bend = road.at(c.s + 0.21 * v)
  const aim = road.at(c.s + 0.49 * v)
  const lane = side * (Math.abs(gap) < 9 ? 1.8 : 0.9)
  const target = clamp(aim.k * 235, -3.1, 3.1) + lane
  const demand = (target - c.u) * 9 - c.side * 3.45 + bend.k * v * v * 1.12 + bend.bank * 14 - c.turn * 17
  const steering = demand > 8 ? 'd' : demand < -8 ? 'a' : ''
  const next = road.turns.find((t) => t.s > c.s + 11)
  const brake = !!next && brakeMargin(c, next, 0.06) > (c.accel < -18 ? -0.8 : 1.8)
  const drift =
    !c.boostedTurn && v > 34 && c.charge < BOOST_CHARGE && (Math.abs(bend.k) > 0.002 || c.charge > 0)
  const left = road.length - c.s
  // In the optional photo-finish exercise, give the trailing driver
  // another shot before the last two bends. Race flat out from 420 m.
  const regroup = options.has('photo') && left < 1220 && left > 420
  const crossing = road.crossings[0].s
  const s = c.s - crossing
  if (options.has('bridge')) {
    // In a bridge exercise, the leader can lift on the approach to
    // regroup. Squeeze in through the straight, unwind and catch the slide.
    if (s > 112 && s < 137 && Math.abs(gap) < 5) return side < 0 ? 'wd' : 'wa'
    if (s >= 137 && s < 151) return side < 0 ? 'wa' : 'wd'
  }
  const approaching = options.has('bridge') && s > -1250 && s < 86
  if ((approaching || regroup) && !brake && gap > 0.65 && !drift) {
    const ahead = gap + (c.v - rival.v) * 1.2
    if (ahead > 2.3) return (ahead > 11 ? 's' : '') + steering
  }
  return (brake ? 's' : 'w') + steering + (drift ? 'h' : '')
}
export function onTrack(frame, seat, side, ms, options) {
  if (!frame) return 'w'
  const m = unpackMatch(frame)
  const last = [...frame.last],
    queue = frame.queue.map((q) => [...q])
  const until = Math.min(m.tick + 38, Math.round(ms * 0.12))
  while (m.tick < until) simulate(m, road, last, queue)
  const c = m.cars[seat]
  return c.finish ? '' : action(c, side, m.cars[1 - seat], options)
}
