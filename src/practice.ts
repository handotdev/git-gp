import { clamp } from './calendar.ts'
import { DT, HZ, MAX_TICKS, type Input } from './drive.ts'
import { msAt, Recorder, type Replay } from './replay.ts'

// Fork the exact entry tick, including lateral momentum, tyre slip and any
// boost in progress. Only the short distance between the two beams counts.
// The old run is read-only and stays in the results URL throughout.
export class Practice {
  readonly source: Replay
  readonly entry: number
  readonly exit: number
  readonly tick: number
  readonly goal: number
  readonly label: string
  readonly station: number
  driver: Recorder
  countdown = 0
  attempts = 0
  result?: number
  best?: number
  timedOut = false
  constructor(source: Replay, station: number) {
    this.source = source
    const t = source.track
    this.station = clamp(station, 0, t.length)
    const begin = clamp(station - 210, 0, t.length - 420)
    this.tick = source.at(source.timeAt(begin)).ticks
    this.entry = source.samples[this.tick].s
    this.exit = Math.min(t.length, begin + 420)
    this.goal = Math.round(source.timeAt(this.exit) - (this.tick * 1000) / HZ)
    const bend = t.turns.find((a) => Math.abs(a.s - station) < 55)
    const first = t.dayAt(this.entry).label,
      last = t.dayAt(this.exit).label
    this.label = (bend ? 'T' + String(bend.id).padStart(2, '0') + ' · ' : '') + first + ' – ' + last
    this.driver = new Recorder(t, source.handling)
    this.reset()
  }
  reset() {
    this.countdown = this.attempts ? HZ : HZ * 2
    this.attempts++
    this.result = undefined
    this.timedOut = false
    const driver = this.driver
    driver.car = { ...this.source.samples[this.tick] }
    for (let i = Math.max(0, this.tick - 95); i <= this.tick; i++)
      driver.recent[i % 96] = { ...this.source.samples[i] }
  }
  get elapsed() {
    return this.result ?? ((this.driver.car.ticks - this.tick) * 1000) / HZ
  }
  get gap() {
    return this.result === undefined ? this.source.gap(this.driver.car) : this.result - this.goal
  }
  get progress() {
    return clamp((this.driver.car.s - this.entry) / (this.exit - this.entry))
  }
  advance(input: Input) {
    if (this.result !== undefined || this.timedOut) return
    if (input.reset) {
      this.reset()
      return
    }
    if (this.countdown) {
      this.countdown--
      return
    }
    const c = this.driver.car,
      from = c.s,
      before = msAt(c)
    this.driver.step(input)
    if (c.s >= this.exit) {
      const crossing = before + ((msAt(c) - before) * (this.exit - from)) / (c.s - from)
      this.result = Math.round(crossing - (this.tick * 1000) / HZ)
      this.best = Math.min(this.result, this.best ?? Infinity)
    } else if (c.ticks >= MAX_TICKS || (c.ticks - this.tick) * DT >= Math.max(25, this.goal / 1000 + 8)) {
      this.timedOut = true
    }
  }
}
