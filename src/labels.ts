import type { Year } from './calendar.ts'

// House circuits use their own names. Keep display text separate
// from the internal slug used by the replay codec and filenames.
export function circuitName(y: Year) {
  return y.origin === 'demo' ? y.handle[0].toUpperCase() + y.handle.slice(1) : '@' + y.handle
}
export function trackLabel(y: Year) {
  return y.origin === 'demo'
    ? 'Built-in / ' + circuitName(y)
    : (y.origin === 'import' ? 'Import' : 'GitHub') + ' / ' + circuitName(y)
}
