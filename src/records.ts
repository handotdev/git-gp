import { type Year, sameYear, year } from './calendar.ts'
import { type Cup, type Race, id, Replay, event } from './replay.ts'
import { course } from './course.ts'
import { HANDLING, time } from './drive.ts'

// A public record belongs to a circuit. The GitHub name identifies the
// course, not the player. Only the winning controls and course are shared.
type Entry = { track: Year; run: Race }
async function request(handle: string, submit?: { course: string; run: Race }) {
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
  if (response.record === null && !submit) return
  const track = year(response.record.track)
  const run: Race = response.record.run
  if (
    track.origin !== 'github' ||
    track.handle !== handle.toLowerCase() ||
    run.handling !== HANDLING ||
    run.demo
  )
    throw Error('Record mismatch.')
  // Reconstruct the run here too. An unreadable record must never prevent
  // a driver from starting a race on a valid public calendar.
  new Replay(course(track), run)
  return { track, run, won: response.won === true, previous: response.previous as number | null }
}
export class Championship {
  cup: Cup
  latest?: Year
  best?: Race
  available: boolean
  result = ''
  detail = ''
  private serial = 0
  constructor(latest: Year, entry?: Entry, available = true) {
    this.cup = event([entry?.track ?? latest])
    if (entry && !sameYear(entry.track, latest)) this.latest = latest
    this.best = entry?.run
    this.available = available
  }
  restore(cup: Cup) {
    this.cup = cup
    if (!this.best) return
    const run = cup.a[0]
    if (this.best.ms === run.ms) {
      this.result = this.best.keys === run.keys ? 'World record' : 'World record tied'
      this.detail = 'Verified finish'
    } else if (this.best.ms < run.ms) this.result = this.gap(run, this.best)
  }
  private gap(run: Race, best: Race) {
    return 'World record ' + time(best.ms) + '  ·  +' + ((run.ms - best.ms) / 1000).toFixed(3) + ' s'
  }
  async finish(r: Race) {
    const version = ++this.serial
    const y = this.cup.tracks[0]
    this.result = 'Verifying finish…'
    this.detail = ''
    try {
      // Someone else may have beaten the ghost since this race started.
      const posted = !this.best || this.best.ms > r.ms
      const response = await request(y.handle, posted ? { course: id(y), run: r } : undefined)
      if (!response || !sameYear(y, response.track)) throw Error('Course changed.')
      if (!this.best || this.best.ms > response.run.ms) this.best = response.run
      if (version !== this.serial) return
      this.available = true
      if (this.best.ms === r.ms) {
        this.detail = response.won
          ? response.previous === null
            ? 'Your ghost sets the pace'
            : ((response.previous - r.ms) / 1000).toFixed(3) + ' s faster  ·  Ghost saved'
          : 'Equal to the millisecond'
      }
      this.result =
        response.won && this.best.ms === r.ms
          ? response.previous === null
            ? 'First world record'
            : 'New world record'
          : this.best.ms === r.ms
            ? 'World record tied'
            : this.gap(r, this.best)
    } catch {
      if (version !== this.serial) return
      this.result = 'World record unavailable · Local finish'
    }
  }
}
export async function championship(handle: string, lookup: (name: string) => Promise<Year>) {
  const [calendar, leader] = await Promise.allSettled([lookup(handle), request(handle)])
  if (calendar.status === 'rejected') throw calendar.reason
  return new Championship(
    calendar.value,
    leader.status === 'fulfilled' ? leader.value : undefined,
    leader.status === 'fulfilled',
  )
}
