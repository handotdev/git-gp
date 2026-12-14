import type { Year } from './calendar.ts'

export const TODAYS_RECORD = "Today's record"

// The old fixture names stay in the replay codec for compatibility.
export function circuitName(y: Year) {
  if (y.origin !== 'demo') return '@' + y.handle
  if (y.handle === 'sundaze') return 'City sprint'
  if (y.handle === 'monsoon') return 'Harbour run'
  return y.handle === 'offshore' ? 'Offshore' : 'Demo track'
}
export function fileStem(y: Year) {
  return y.origin === 'demo' ? circuitName(y).toLowerCase().replaceAll(' ', '-') : y.handle
}
export function trackLabel(y: Year) {
  return y.origin === 'demo'
    ? 'Demo / ' + circuitName(y)
    : (y.origin === 'import' ? 'Import' : 'GitHub') + ' / ' + circuitName(y)
}
