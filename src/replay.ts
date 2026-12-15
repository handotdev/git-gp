import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate'
import { year, type Year, clamp, mix } from './calendar.ts'
import { course, GENERATOR, DAILY_GENERATOR, generation, type Course } from './course.ts'
import { start, tick, MAX_TICKS, HZ, HANDLING, type Handling, type Input, type Car } from './drive.ts'
export const MAX_REPLAY = 65536
export const MAX_LINK = 24000
const MAX_RAW = 405000
type RecordedHandling = Exclude<Handling, 1 | 2>
export type Race = {
  ms: number
  keys: string
  handling?: RecordedHandling
  demo?: true
  reverse?: true
}
// Handling updates keep the same courses and leaderboard. Existing
// winners are played with the handling model that recorded their lap.
export const RECORD_SERIES = 4
export const rankedHandling = (version: unknown) =>
  version === RECORD_SERIES || version === 5 || version === HANDLING
export type Cup = { version: number; tracks: Year[]; a: Race[]; b: Race[]; demo?: boolean }
export const event = (tracks: Year[]): Cup => ({
  version: tracks.length ? generation(tracks[0]) : GENERATOR,
  tracks,
  a: [],
  b: [],
})
export const msAt = (c: Car) => c.finish || (1000 * c.ticks) / HZ
export const binary = (b: Uint8Array) => {
  let text = ''
  for (let i = 0; i < b.length; i += 8192) text += String.fromCharCode(...b.subarray(i, i + 8192))
  return btoa(text).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_')
}
function bytes(text: string, limit = MAX_REPLAY) {
  if (typeof text !== 'string' || text.length > limit || !/^[A-Za-z0-9_-]+$/.test(text))
    throw Error('Invalid data size or encoding.')
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
}
export function digest(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}
export function id(y: Year) {
  return 'gp.' + generation(y) + '.' + digest(JSON.stringify([y.start, y.counts, y.levels]))
}
export const code = (v: Input) =>
  Math.round(clamp(v.turn, -1, 1) * 7) +
  7 +
  (v.gas ? 16 : 0) +
  (v.brake ? 32 : 0) +
  (v.drift ? 64 : 0) +
  (v.reset ? 128 : 0)
export const keys = (b: number): Input => ({
  turn: ((b & 15) - 7) / 7,
  gas: !!(b & 16),
  brake: !!(b & 32),
  drift: !!(b & 64),
  reset: !!(b & 128),
})
export class Recorder {
  car = start()
  private usedReverse = false
  inputs = new Uint8Array(MAX_TICKS)
  recent: Car[] = []
  track: Course
  private readonly handling: RecordedHandling
  constructor(t: Course, handling: RecordedHandling = HANDLING) {
    this.track = t
    this.handling = handling
    this.recent[0] = { ...this.car }
  }
  trace = (tick: number) => this.recent[tick % 96]
  step(input: Input) {
    if (this.car.finish || this.car.ticks >= MAX_TICKS) return
    const value = code(input)
    this.inputs[this.car.ticks] = value
    tick(this.car, this.track, keys(value), this.handling)
    if (this.car.v < 0) this.usedReverse = true
    this.recent[this.car.ticks % 96] = { ...this.car }
  }
  save(): Race {
    if (!this.car.finish) throw Error('Cross the finish first.')
    const run: Race = {
      ms: this.car.finish,
      keys: binary(this.inputs.slice(0, this.car.ticks)),
      handling: this.handling,
    }
    if (this.usedReverse) run.reverse = true
    return run
  }
}
function readRace(r: Race) {
  if (!r || !Number.isSafeInteger(r.ms) || r.ms < 42000 || r.ms > (MAX_TICKS * 1000) / HZ)
    throw Error('Invalid race time.')
  if (r.handling !== undefined && r.handling !== 3 && !rankedHandling(r.handling))
    throw Error('Unsupported handling version.')
  const inputs = bytes(r.keys, (MAX_TICKS * 4) / 3)
  if (
    inputs.length > MAX_TICKS ||
    Math.abs((inputs.length * 1000) / HZ - r.ms) > 9 ||
    inputs.some((v) => (v & 15) === 15)
  )
    throw Error('Bad replay length or steering.')
  return inputs
}
export class Replay {
  readonly handling?: RecordedHandling
  samples: Car[] = []
  splits: Car[] = []
  private passes: { lo: number; hi: number }[] = []
  track: Course
  result: Car
  trace = (tick: number) => this.samples[tick]
  constructor(track: Course, race: Race) {
    this.track = track
    const input = readRace(race)
    this.handling = race.handling
    // Initial tapes had no version field. The first reverse-capable
    // release marked only runs which actually used that gear.
    const handling = race.handling ?? (race.reverse ? 2 : 1)
    const c = start()
    this.samples.push({ ...c })
    this.splits.push(this.samples[0])
    for (const b of input) {
      tick(c, track, keys(b), handling)
      const copy = { ...c }
      this.samples.push(copy)
      if (c.s > this.splits.at(-1)!.s) this.splits.push(copy)
      // Index uninterrupted forward travel. Most runs have one range.
      // A stop, reverse or recovery can put a second pass over a split.
      if (c.s > this.samples[c.ticks - 1].s) {
        const pass = this.passes.at(-1)
        if (pass?.hi === c.ticks - 1) pass.hi = c.ticks
        else this.passes.push({ lo: c.ticks - 1, hi: c.ticks })
      }
    }
    if (c.finish !== race.ms || c.ticks !== input.length)
      throw Error('The recorded inputs did not produce this finish time.')
    this.result = c
  }
  at(ms: number) {
    if (ms >= this.result.finish) return this.result
    // Subtracting the intro from a video timestamp can put a frame a few
    // floating-point units before an exact tick. Use the same tolerance
    // as frame() so discrete cues (boost, recovery, HUD) follow the pose.
    const tick = Math.floor((ms * HZ) / 1000 + 1e-6)
    return this.samples[clamp(tick, 0, this.samples.length - 1)]
  }
  // The last physics tick is generally only a fraction of a step. Sample
  // continuous quantities at the actual timing beam for close finishes.
  frame(ms: number) {
    const a = this.at(ms),
      b = this.samples[a.ticks + 1]
    if (!b || ms <= msAt(a)) return a
    const f = clamp((ms - msAt(a)) / (msAt(b) - msAt(a)))
    if (f < 1e-6 || b.resets !== a.resets) return a
    const state = { ...a }
    for (const k of [
      's',
      'v',
      'u',
      'accel',
      'turn',
      'side',
      'dist',
      'slip',
      'slowYaw',
      'yawOffset',
      'spin',
      'impact',
    ] as const)
      state[k] = mix(a[k], b[k], f)
    return state
  }
  timeAt(s: number) {
    if (s <= 0) return 0
    if (s >= this.track.length) return this.result.finish
    return this.crossing(s, this.splits, 0, this.splits.length - 1)
  }
  private crossing(s: number, points: Car[], lo: number, hi: number) {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (points[mid].s < s) lo = mid
      else hi = mid
    }
    // The record directly below this one can be many seconds old if
    // the driver backed up. Interpolate only the tick that crossed s.
    const b = points[hi],
      a = this.samples[b.ticks - 1]
    return mix(msAt(a), msAt(b), (s - a.s) / (b.s - a.s))
  }
  gap(c: Car, ms = msAt(c)) {
    // A parked driver is level with a ghost still behind the start line.
    if (c.s <= 0) return this.frame(ms).s <= 0 ? 0 : ms
    if (this.passes.length === 1 || c.finish) return ms - this.timeAt(c.s)
    const rival = this.frame(ms).s
    if (Math.abs(c.s - rival) < 1e-8) return 0
    // Official sectors keep the first crossing. For the moving display
    // use the last crossing if behind, or the next one if ahead.
    const behind = c.s < rival
    for (let i = 0; i < this.passes.length; i++) {
      const { lo, hi } = this.passes[behind ? this.passes.length - 1 - i : i]
      const a = this.samples[lo],
        b = this.samples[hi]
      if (behind ? msAt(a) > ms : msAt(b) < ms) continue
      if (c.s >= a.s && c.s <= b.s) return ms - this.crossing(c.s, this.samples, lo, hi)
    }
    return ms - this.timeAt(c.s)
  }
}
export function pack(cup: Cup) {
  if (cup.tracks.some((y) => generation(y) !== cup.version)) throw Error('Mixed course versions.')
  const raw = JSON.stringify({
    version: cup.version,
    tracks: cup.tracks.map(year),
    a: cup.a,
    b: cup.b,
    ...(cup.demo ? { demo: true } : {}),
  })
  if (raw.length > MAX_RAW) throw Error('The replay is too large.')
  const text = binary(deflateSync(strToU8(raw), { level: 7 }))
  if (text.length + 14 > MAX_REPLAY) throw Error('The replay is too large to share.')
  return 'gp1.' + digest(text) + '.' + text
}
export function unpack(src: string): Cup {
  if (typeof src !== 'string' || src.length > MAX_REPLAY) throw Error('Replay exceeds 64 KB.')
  const [v, h, data, ...tail] = src.split('.')
  if (v !== 'gp1' || tail.length || !data || h !== digest(data))
    throw Error('Invalid replay. Copy the complete git.gp link or use the .gp file.')
  const raw = inflateSync(bytes(data), { out: new Uint8Array(MAX_RAW + 1) })
  if (raw.length > MAX_RAW) throw Error('Expanded replay exceeds the limit.')
  const c = JSON.parse(strFromU8(raw))
  if (
    ![1, GENERATOR, DAILY_GENERATOR].includes(c?.version) ||
    !Array.isArray(c.tracks) ||
    ![1, 2].includes(c.tracks.length)
  )
    throw Error('Incompatible track version.')
  const tracks: Year[] = c.tracks.map(year)
  if (c.version !== GENERATOR) for (const y of tracks) y.generator = c.version
  const cup = event(tracks)
  if (c.demo === true) cup.demo = true
  if (
    !Array.isArray(c.a) ||
    !Array.isArray(c.b) ||
    c.a.length > cup.tracks.length ||
    c.b.length > cup.tracks.length ||
    (c.b.length && c.a.length < cup.tracks.length)
  )
    throw Error('Invalid legs.')
  for (const which of ['a', 'b'] as const) {
    for (const [i, run] of c[which].entries()) {
      const race: Race = { ms: run?.ms, keys: run?.keys }
      if (run?.handling !== undefined) race.handling = run.handling
      if (run?.reverse === true) race.reverse = true
      // Carry automated provenance with the inputs when the driver moves
      // from a two-car film to a solo challenge. Early gp1 files marked A.
      if (run?.demo === true || (which === 'a' && cup.demo)) race.demo = true
      new Replay(course(cup.tracks[i]), race)
      cup[which].push(race)
    }
  }
  if (cup.a[0]?.demo) cup.demo = true
  return cup
}
export function totals(cup: Cup) {
  const sum = (r: Race[]) => r.reduce((s, x) => s + x.ms, 0)
  return { a: sum(cup.a), b: sum(cup.b), margin: sum(cup.b) - sum(cup.a) }
}
export function battle(cup: Cup) {
  // Compare first passage times at equal progress. Search to sub-metre
  // precision and keep the last decisive change of the aggregate lead.
  let lead = 0,
    delta = 0
  let change: { leg: number; s: number; corner: number | undefined; day: string } | undefined
  for (const [leg, data] of cup.tracks.entries()) {
    if (!cup.a[leg] || !cup.b[leg]) break
    const track = course(data),
      a = new Replay(track, cup.a[leg]),
      b = new Replay(track, cup.b[leg])
    const diff = (s: number) => delta + b.timeAt(s) - a.timeAt(s)
    let anchor = 0
    for (let i = 1; i <= Math.ceil(track.length * 2); i++) {
      const s = Math.min(i * 0.5, track.length),
        d = diff(s)
      if (Math.abs(d) < (s === track.length ? 0.5 : 1)) continue
      if (lead && lead !== Math.sign(d)) {
        let lo = anchor,
          hi = s
        for (let j = 0; j < 18; j++) {
          const mid = (lo + hi) * 0.5
          if (Math.sign(diff(mid)) === lead) lo = mid
          else hi = mid
        }
        const turn = track.turns.find(
          (turn) => hi >= turn.start && hi <= turn.end && Math.abs(track.at(hi).k) > 0.00135,
        )
        change = { leg, s: hi, corner: turn?.id, day: track.dayAt(hi).label }
      }
      lead = Math.sign(d)
      anchor = s
    }
    delta += cup.b[leg].ms - cup.a[leg].ms
  }
  return change
}
