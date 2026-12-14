import { demo } from './calendar.ts'
import { digest, id, type Cup, type Race } from './replay.ts'

// The fixed camera cuts belong to one pair of input tapes. A different
// calendar, old course or rematch gets its own edit from highlights.ts.
export const feature = { rival: 75329, winner: 75322, short: 18 }
export const runLength = (ms: number) => Math.ceil(ms / 1000 + 10.5) + 0.5

export function featuredRace(cup: Cup, rival?: Race, winner?: Race) {
  return (
    !!cup.demo &&
    cup.tracks.length === 1 &&
    id(cup.tracks[0]) === id(demo()) &&
    rival?.ms === feature.rival &&
    digest(rival.keys) === 'pdjdax' &&
    (!winner || (winner.ms === feature.winner && digest(winner.keys) === '5dsjr9'))
  )
}
