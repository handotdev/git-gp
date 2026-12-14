import { circuitName } from './labels.ts'
import { type Cup, totals } from './replay.ts'
import type { Year } from './calendar.ts'
import { time } from './drive.ts'

// GitHub handles may belong to different people on X. Keep them untagged.
const label = (y: Year) => (y.origin === 'demo' ? circuitName(y) : y.handle)

export function caption(c: Cup) {
  if (c.tracks.length === 2) {
    const { a, b, margin } = totals(c)
    const tracks = c.tracks.map(label).join(' & ')
    if (!c.b.length) return `🏁 ${time(a)} across ${tracks}\n\nCan you beat it?`
    const gap = Math.abs(margin)
    const result = gap
      ? gap < 1000
        ? `${gap} ms apart`
        : `${(gap / 1000).toFixed(3)} s apart`
      : 'Dead heat'
    return `🏁 ${tracks}\n${time(a)} vs ${time(b)}\n\n${result}`
  }
  const track = c.tracks[0]
  const name =
    track.origin === 'demo'
      ? label(track)
      : label(track) + (track.origin === 'github' ? '’s GitHub track' : '’s track')
  return `🏁 ${time(c.a[0].ms)} on ${name}\n\nCan you beat it?`
}
