import { DAY, handleOK, iso, raceDay, type Year, sameYear, year } from './calendar.ts'
import { type Cup, type Race, id, Replay, event, rankedHandling } from './replay.ts'
import { course, dailyTrack, DAILY_GENERATOR } from './course.ts'
import { time } from './drive.ts'
import { TODAYS_RECORD } from './labels.ts'
import type { Proof } from './claim.ts'
import { capture } from './analytics.ts'

export const NEW_RECORD = 'New record'

// The track belongs to the calendar owner. The driver is the GitHub
// identity returned by the server, absent on pre-sign-in records.
type Entry = { track: Year; run: Race; driver?: string }
type Standings = {
  day: string
  resetAt: number
  record?: Entry
  clientId?: string
  won?: boolean
  previous?: number
}
class ClosedTrack extends Error {}

async function request(
  handle: string,
  submit?: { day: string; course: string; run: Race; proof: Proof },
): Promise<Standings> {
  const body = submit && JSON.stringify(submit)
  const res = await fetch('/api/record?user=' + encodeURIComponent(handle.toLowerCase()), {
    cache: 'no-store',
    signal: AbortSignal.timeout(body ? 24000 : 10000),
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: body.length < 62000,
        }
      : {}),
  })
  if (res.status === 409) throw new ClosedTrack()
  if (!res.ok) throw Error('Record unavailable.')
  const response = await res.json()
  const day = response.day
  const midnight = Date.parse(day)
  if (!Number.isFinite(midnight) || iso(midnight) !== day) throw Error('Invalid race date.')
  // Use the server clock for rollover even on a device with a skewed clock.
  const server = Date.parse(res.headers.get('Date') || '')
  const resetAt = midnight + DAY + (Number.isFinite(server) ? Date.now() - server : 0)
  const clientId = typeof response.clientId === 'string' ? response.clientId : undefined
  if (response.record === null && !submit) return { day, resetAt, clientId }
  const snapshot = year(response.record.track)
  const track = response.record.track.generator === DAILY_GENERATOR ? dailyTrack(snapshot) : snapshot
  const run: Race = response.record.run
  const driver = response.record.driver
  if (
    track.origin !== 'github' ||
    raceDay(track) !== day ||
    track.handle !== handle.toLowerCase() ||
    !rankedHandling(run.handling) ||
    run.demo ||
    (driver !== undefined && !handleOK(driver))
  )
    throw Error('Record mismatch.')
  // An unreadable record must never prevent a driver from starting a race.
  new Replay(course(track), run)
  return {
    day,
    resetAt,
    record: { track, run, driver },
    clientId,
    won: response.won === true,
    previous: response.previous,
  }
}

export class Championship {
  cup: Cup
  resetAt: number
  best?: Race
  driver?: string
  clientId?: string
  eligible = false
  dismissed = false
  result = ''
  detail = ''
  private serial = 0
  constructor(latest: Year, standings: Partial<Standings> = {}) {
    const record = standings.record
    this.cup = event([record?.track ?? dailyTrack(latest)])
    this.resetAt = standings.resetAt ?? Date.parse(raceDay(latest)) + DAY
    this.best = record?.run
    this.driver = record?.driver
    this.clientId = standings.clientId
  }
  get leader() {
    return this.driver ? '@' + this.driver : TODAYS_RECORD
  }
  get expired() {
    return Date.now() >= this.resetAt
  }
  close() {
    ++this.serial
    this.resetAt = 0
    this.eligible = false
    this.result = ''
    this.detail = 'Track closed. Race again for today’s track.'
  }
  restore(cup: Cup) {
    this.cup = cup
    this.compare(cup.a[0])
    this.dismissed = true
  }
  private compare(run: Race, won = false, previous?: number) {
    this.result = this.detail = ''
    const best = this.best
    this.eligible = !best || run.ms < best.ms
    if (!best || this.eligible) {
      if (this.clientId) this.result = NEW_RECORD
      else this.detail = 'Lap saved locally'
    } else if (best.ms === run.ms) {
      const tied = !won && run.keys !== best.keys
      this.result = won ? NEW_RECORD : TODAYS_RECORD
      const by = this.driver ? (won ? ' by @' : tied ? 'Tied with @' : 'Set by @') + this.driver : ''
      const faster = previous ? ((previous - run.ms) / 1000).toFixed(3) + ' s faster' : ''
      this.detail = [won ? TODAYS_RECORD + by : by, faster].filter(Boolean).join(' · ')
    } else {
      this.detail = [
        TODAYS_RECORD,
        this.driver ? this.leader : '',
        time(best.ms),
        '+' + ((run.ms - best.ms) / 1000).toFixed(3) + ' s',
      ]
        .filter(Boolean)
        .join(' · ')
    }
  }
  async finish(run: Race, proof?: Proof) {
    const version = ++this.serial
    const y = this.cup.tracks[0]
    this.eligible = this.dismissed = false
    this.result = ''
    this.detail = proof ? 'Publishing your lap…' : 'Verifying finish…'
    try {
      // An ordinary finish reads current standings. Only the return from
      // GitHub can submit a lap, and the server rechecks the winner then.
      const day = raceDay(y)
      const response = await request(y.handle, proof ? { day, course: id(y), run, proof } : undefined)
      if (proof && response.won) capture('record_claimed', { lap_time_ms: run.ms })
      if (version !== this.serial) return
      const entry = response.record
      if (response.day !== day || (entry && !sameYear(y, entry.track))) return this.close()
      this.resetAt = response.resetAt
      if (entry && (!this.best || this.best.ms >= entry.run.ms)) {
        this.best = entry.run
        this.driver = entry.driver
      }
      if (!proof) this.clientId = response.clientId
      this.compare(run, response.won, response.previous)
    } catch (e) {
      if (version !== this.serial) return
      if (e instanceof ClosedTrack || this.expired) return this.close()
      this.eligible = !!proof
      this.detail = proof ? 'Couldn’t publish this lap. Try again.' : 'Lap saved locally'
    }
  }
}

export async function championship(handle: string, lookup: (name: string) => Promise<Year>) {
  // The calendar and record requests can straddle midnight. Never attach
  // yesterday's ghost to today's grid or start a race on a stale response.
  for (let attempt = 0; attempt < 2; attempt++) {
    const [calendar, leader] = await Promise.allSettled([lookup(handle), request(handle)])
    if (calendar.status === 'rejected') throw calendar.reason
    if (leader.status === 'rejected') return new Championship(calendar.value)
    if (leader.value.day === raceDay(calendar.value) && Date.now() < leader.value.resetAt)
      return new Championship(calendar.value, leader.value)
  }
  throw Error('The daily track is changing. Try again in a moment.')
}
