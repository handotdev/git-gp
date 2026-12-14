import type { Year } from './calendar.ts'

// House circuits use their own names. Keep display text separate
// from the internal slug used by the replay codec and filenames.
export function circuitName(y: Year) {
  if (y.origin !== 'demo') return '@' + y.handle
  if (y.handle === 'sundaze') return 'City sprint'
  if (y.handle === 'monsoon') return 'Harbour run'
  return y.handle === 'offshore' ? 'Offshore' : 'Demo track'
}
export function trackLabel(y: Year) {
  return y.origin === 'demo'
    ? 'Demo / ' + circuitName(y)
    : (y.origin === 'import' ? 'Import' : 'GitHub') + ' / ' + circuitName(y)
}
