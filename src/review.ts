import { angles } from './cameras.ts'
import { clamp } from './calendar.ts'
import { time } from './drive.ts'
import { icon } from './shell.ts'
import type { Replay } from './replay.ts'
import './review.css'

export type Lead = { s: number; offset: number; label: string }

// A run can revisit a station after a reset. Scrub by time, but markers
// and date selections always point at that day's first passage.
export class Review {
  stopped = false
  speed = 1
  angle = 0
  lead?: Lead
  replay: Replay
  bar: HTMLElement
  range: HTMLInputElement
  move: (ms: number) => void
  dirty: () => void
  constructor(tools: Element, run: Replay, move: (ms: number) => void, dirty: () => void, lead?: Lead) {
    this.replay = run
    this.move = move
    this.dirty = dirty
    this.lead = lead
    const el = (this.bar = document.createElement('div'))
    el.className = 'transport'
    el.setAttribute('aria-label', 'Replay controls')
    el.innerHTML = `
      <button data-review="play" aria-label="Pause replay" title="Space">${icon('pause')}</button>
      <button data-review="back" aria-label="Rewind five seconds" title="Rewind five seconds">${icon('repeat')}5</button>
      <div class="slider">
        <input aria-label="Replay position" type="range" min="0" max="${run.result.finish}" step="1" value="0">
      </div>
      <button data-review="speed" aria-label="Change playback speed">1×</button>
      <button data-review="camera" title="Change view (V)" aria-label="Change camera">${icon('camera')}<span>Chase</span></button>
      ${lead ? '<button data-review="lead" aria-label="Replay lead change">' + icon('play') + ' ' + lead.label + '</button>' : ''}`
    tools.append(el)
    this.range = el.querySelector('input')!
    this.range.oninput = () => {
      this.stop(true)
      this.move(Math.min(run.result.finish - 1, Number(this.range.value)))
    }
    this.button('play').onclick = () => this.stop(!this.stopped)
    this.button('speed').onclick = () => this.changeSpeed()
    this.button('camera').onclick = () => this.changeView()
    this.button('back').onclick = () => this.scrub(-5000)
    if (lead) {
      this.button('lead').onclick = () => this.jumpLead()
      this.changeSpeed(0.5)
    }
    const points = [
      ...run.track.cal.months.slice(1).map((d) => ({ s: run.track.dayS(d.id), major: false })),
    ]
    if (lead) points.push({ s: lead.s, major: true })
    for (const { s, major } of points) {
      const mark = document.createElement('i')
      if (major) mark.className = 'lead'
      mark.style.left = (100 * run.timeAt(s)) / run.result.finish + '%'
      this.range.after(mark)
    }
    this.update(0)
  }
  button(name: string) {
    return this.bar.querySelector<HTMLButtonElement>('[data-review="' + name + '"]')!
  }
  get mode() {
    return angles[this.angle]
  }
  stop(value: boolean) {
    this.stopped = value
    this.button('play').innerHTML = icon(value ? 'play' : 'pause')
    this.button('play').setAttribute('aria-label', value ? 'Play replay' : 'Pause replay')
    this.dirty()
  }
  scrub(offset: number) {
    this.move(clamp(Number(this.range.value) + offset, 0, this.replay.result.finish - 1))
  }
  jumpLead() {
    if (!this.lead) return
    this.move(Math.max(0, this.replay.timeAt(this.lead.s) - 2350))
    this.stop(false)
    this.changeSpeed(0.5)
  }
  changeSpeed(speed?: number) {
    const steps = [1, 2, 0.25, 0.5]
    this.speed = speed ?? steps[(steps.indexOf(this.speed) + 1) % steps.length]
    this.button('speed').textContent = this.speed + '×'
  }
  changeView() {
    this.angle = (this.angle + 1) % angles.length
    const button = this.button('camera')
    button.querySelector('span')!.textContent = this.mode
    button.setAttribute('aria-label', this.mode + ' view. Change camera.')
    this.dirty()
  }
  key(code: string) {
    switch (code) {
      case 'Space':
        this.stop(!this.stopped)
        break
      case 'ArrowLeft':
        this.scrub(-5000)
        break
      case 'ArrowRight':
        this.scrub(5000)
        break
      case 'Comma':
      case 'Period':
        this.stop(true)
        this.scrub(code === 'Comma' ? -1000 / 120 : 1000 / 120)
        break
      case 'KeyV':
        this.changeView()
        break
      case 'KeyL':
        this.changeSpeed()
        break
      default:
        return false
    }
    return true
  }
  update(ms: number) {
    this.range.value = String(ms)
    this.range.setAttribute('aria-valuetext', time(ms))
    this.range.style.setProperty('--played', (100 * ms) / this.replay.result.finish + '%')
    if (this.lead) {
      const timeTo = this.replay.timeAt(this.lead.s) - ms
      this.button('lead').classList.toggle('passing', Math.abs(timeTo) < 460)
    }
  }
}
