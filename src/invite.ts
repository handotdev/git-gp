import { circuitName } from './labels.ts'
import { type Cup, totals } from './replay.ts'
import type { Course } from './course.ts'
import type { Year } from './calendar.ts'
import { time } from './drive.ts'

const label = (y: Year) =>
  y.origin === 'demo'
    ? circuitName(y).replace(/ Circuit$/, '')
    : y.handle + (y.origin === 'import' ? ' import' : '')
// Captions are optional. Omit @ so a copied challenge doesn't mention
// a GitHub namesake on a different social network.
export function caption(c: Cup, t: Course) {
  if (c.tracks.length === 2) {
    const { a, b, margin } = totals(c)
    const names = c.tracks.map(label).join(' and ')
    if (!c.b.length)
      return (
        'Home & Away on git.gp. Can you beat my combined ' + time(a) + ' on the ' + names + ' circuits?'
      )
    const delta = Math.abs(margin)
    return (
      'Home & Away on git.gp. ' +
      names +
      ' · ' +
      time(a) +
      ' vs ' +
      time(b) +
      '. ' +
      (delta ? delta.toLocaleString('en-US') + ' ms apart.' : 'A dead heat.')
    )
  }
  const cal = t.cal,
    first = cal.data,
    labelled = label(first)
  const place =
    first.origin === 'demo'
      ? circuitName(first)
      : first.origin === 'github'
        ? labelled + '’s GitHub calendar'
        : 'the ' + labelled + ' calendar'
  const bay = t.crossings[0]
  let note = ''
  if (!cal.active)
    note =
      'No contributions. Just ' +
      (t.length / 1000).toFixed(2) +
      ' km of bends over open water on ' +
      place +
      '.'
  else if (bay) {
    note =
      'A ' +
      bay.length +
      '-day gap on ' +
      place +
      ' turned into a ' +
      Math.round(bay.end - bay.s) +
      ' m suspension bridge.'
  } else if (cal.streak?.length >= 3) {
    const n = cal.streak.length
    note = 'A ' + n + '-day streak on ' + place + ' put ' + n + ' light arches over the road.'
  } else
    note =
      'I raced through ' +
      cal.active +
      (cal.active === 1 ? ' tower' : ' towers') +
      ' built from ' +
      place +
      '.'
  return note + ' Beat my ' + time(c.a[0].ms) + ' on git.gp.'
}
