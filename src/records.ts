import { handleOK, type Year, sameYear, year } from './calendar.ts'
import { type Cup, type Race, id, Replay, event, rankedHandling } from './replay.ts'
import { course } from './course.ts'
import { time } from './drive.ts'
import type { Proof } from './claim.ts'

export const NEW_RECORD = 'New record'

// The track belongs to the calendar owner. The driver is the GitHub
// identity returned by the server, absent on pre-sign-in records.
type Entry = { track: Year; run: Race; driver?: string }
type Standings = { record?: Entry; clientId?: string; won?: boolean; previous?: number }

async function request(
  handle: string,
  submit?: { course: string; run: Race; proof: Proof },
): Promise<Standings> {
  const body = submit && JSON.stringify(submit)
  const res = await fetch('/api/record?user=' + encodeURIComponent(handle.toLowerCase()), {
    cache: 'no-store',
    signal: AbortSignal.timeout(body ? 24000 : 5500),
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: body.length < 62000,
        }
      : {}),
  })
  if (!res.ok) throw Error('Record unavailable.')
  const response = await res.json()
  const clientId = typeof response.clientId === 'string' ? response.clientId : undefined
  if (response.record === null && !submit) return { clientId }
  const track = year(response.record.track)
  const run: Race = response.record.run
  const driver = response.record.driver
  if (
    track.origin !== 'github' ||
    track.handle !== handle.toLowerCase() ||
    !rankedHandling(run.handling) ||
    run.demo ||
    (driver !== undefined && !handleOK(driver))
  )
    throw Error('Record mismatch.')
  // An unreadable record must never prevent a driver from starting a race.
  new Replay(course(track), run)
  return {
    record: { track, run, driver },
    clientId,
    won: response.won === true,
    previous: response.previous,
  }
}

export class Championship {
  cup: Cup
  latest?: Year
  best?: Race
  driver?: string
  clientId?: string
  eligible = false
  dismissed = false
  result = ''
  detail = ''
  private serial = 0
  constructor(latest: Year, standings: Standings = {}) {
    const { record } = standings
    this.cup = event([record?.track ?? latest])
    if (record && !sameYear(record.track, latest)) this.latest = latest
    this.best = record?.run
    this.driver = record?.driver
    this.clientId = standings.clientId
  }
  get leader() {
    return this.driver ? '@' + this.driver : 'Fastest lap time'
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
      this.result = won ? NEW_RECORD : tied ? 'Fastest lap tied' : 'Fastest lap time'
      const by = this.driver ? (tied ? 'Held by @' : 'Set by @') + this.driver : ''
      const faster = previous ? ((previous - run.ms) / 1000).toFixed(3) + ' s faster' : ''
      this.detail = [by, faster].filter(Boolean).join(' · ')
    } else {
      this.detail =
        this.leader + ' ' + time(best.ms) + ' · +' + ((run.ms - best.ms) / 1000).toFixed(3) + ' s'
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
      const response = await request(y.handle, proof ? { course: id(y), run, proof } : undefined)
      if (version !== this.serial) return
      const entry = response.record
      if (entry && !sameYear(y, entry.track)) throw Error('Course changed.')
      if (entry && (!this.best || this.best.ms >= entry.run.ms)) {
        this.best = entry.run
        this.driver = entry.driver
      }
      if (!proof) this.clientId = response.clientId
      this.compare(run, response.won, response.previous)
    } catch {
      if (version !== this.serial) return
      this.eligible = !!proof
      this.detail = proof ? 'Couldn’t publish this lap. Try again.' : 'Lap saved locally'
    }
  }
}

export async function championship(handle: string, lookup: (name: string) => Promise<Year>) {
  const [calendar, leader] = await Promise.allSettled([lookup(handle), request(handle)])
  if (calendar.status === 'rejected') throw calendar.reason
  return new Championship(calendar.value, leader.status === 'fulfilled' ? leader.value : undefined)
}
