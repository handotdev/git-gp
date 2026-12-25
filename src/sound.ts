import type { Strike } from './prediction.ts'
import { clamp, mix, rnd, smooth } from './calendar.ts'
import { GO, LIGHT_ONE, LIGHT_STEP } from './grid.ts'
import { BOOST_CHARGE, type Car } from './drive.ts'
import type { Course } from './course.ts'
export const boundaries = [0, 65, 106, 148, 186, 224, 260, 287, 318]
export function gear(v: number) {
  let n = 1
  while (n < 8 && v * 3.6 >= boundaries[n]) n++
  return n
}
type Tone = { hz: AudioParam; gain: AudioParam }
function gain(ctx: BaseAudioContext, to: AudioNode, amount = 0) {
  const node = ctx.createGain()
  node.gain.value = amount
  node.connect(to)
  return node
}
function filter(ctx: BaseAudioContext, to: AudioNode, type: BiquadFilterType, hz: number, q: number) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = hz
  f.Q.value = q
  f.connect(to)
  return f
}
function wave(ctx: BaseAudioContext, to: AudioNode, partials: number[]): Tone {
  const node = ctx.createOscillator(),
    volume = gain(ctx, to)
  const real = new Float32Array(partials.length + 1),
    im = new Float32Array(real.length)
  for (let i = 1; i < real.length; i++) {
    real[i] = Math.sin(i ** 2 * 3.61) * partials[i - 1]
    im[i] = Math.cos(i ** 2 * 3.61) * partials[i - 1]
  }
  node.setPeriodicWave(ctx.createPeriodicWave(real, im))
  node.connect(volume)
  node.start()
  return { hz: node.frequency, gain: volume.gain }
}
function set(p: AudioParam, x: number, t: number, fade = 0.03) {
  p.setTargetAtTime(x, t, fade)
}
export type AudioState = {
  c: Car
  t: Course
  intro: number
  outro: number
  on: boolean
  music: boolean
  warmup?: { seconds: number; throttle: boolean }
  score?: number
  strike?: Strike
  rubbing?: number
  rival?: Car
}
export class Synth {
  ctx: BaseAudioContext
  master: GainNode
  engine: GainNode
  boost: Tone
  tires: Tone
  base: Tone
  intake: Tone
  gearbox: Tone
  air: GainNode
  skid: GainNode
  band: BiquadFilterNode
  song: GainNode
  impact: AudioBuffer
  private struck?: Strike
  private other?: { motor: Tone; pan: AudioParam; rubber: GainNode; grit: BiquadFilterNode }
  echo: DelayNode
  last = { intro: -1, g: 1, charge: 0, boost: 0, hits: 0, s: 0, ticks: 0, on: false, beat: -1, finish: 0 }
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -10
    comp.ratio.value = 4
    comp.knee.value = 5
    comp.attack.value = 0.008
    comp.release.value = 0.17
    comp.connect(ctx.destination)
    this.master = gain(ctx, comp, 0)
    this.song = gain(ctx, this.master, 0.55)
    this.engine = gain(ctx, this.master, 0.65)
    const tone = filter(ctx, this.engine, 'lowpass', 3140, 0.57)
    this.base = wave(
      ctx,
      tone,
      [
        0.72, 0.63, 0.12, 0.83, 0.28, 0.15, 0.18, 0.7, 0.06, 0.13, 0.17, 0.41, 0.1, 0.11, 0.13, 0.19, 0.09,
        0.08, 0.045, 0.16, 0.02, 0.05, 0.05, 0.074,
      ],
    )
    this.intake = wave(
      ctx,
      tone,
      [0.3, 0.7, 0.17, 1, 0.08, 0.09, 0.05, 0.39, 0.05, 0.11, 0.06, 0.25, 0.12, 0.02, 0.037, 0.18],
    )
    this.gearbox = wave(ctx, this.engine, [1, 0.15, 0.33, 0.13])
    this.boost = wave(ctx, this.engine, [1, 0.45, 0.19, 0.09])
    this.tires = wave(ctx, this.engine, [1, 0.32, 0.11, 0.32, 0.19, 0.06, 0.12, 0.07, 0.12, 0.09])
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = rnd(i + 193) * 2 - 1
    this.impact = buffer
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    src.start()
    this.air = gain(ctx, this.engine)
    src.connect(filter(ctx, this.air, 'lowpass', 1300, 0.48))
    this.skid = gain(ctx, this.engine)
    this.band = filter(ctx, this.skid, 'bandpass', 1280, 0.7)
    src.connect(this.band)
    this.echo = ctx.createDelay(1)
    this.echo.delayTime.value = 0.336
    this.echo.connect(gain(ctx, this.song, 0.19))
    this.echo.connect(gain(ctx, this.echo, 0.21))
  }
  hit(
    t: number,
    hz: number,
    amp: number,
    duration: number,
    shape: OscillatorType | 'noise' = 'sine',
    end = hz,
    pan = 0,
    send = false,
  ) {
    const ctx = this.ctx,
      dest = send ? this.song : this.master
    const stereo = ctx.createStereoPanner()
    stereo.pan.value = pan
    stereo.connect(dest)
    if (send) stereo.connect(this.echo)
    const a = gain(ctx, stereo),
      vol = a.gain
    vol.setValueAtTime(0, t)
    vol.linearRampToValueAtTime(amp, t + 0.008)
    vol.exponentialRampToValueAtTime(0.00015, t + duration)
    if (shape === 'noise') {
      const n = ctx.createBufferSource()
      n.buffer = this.impact
      const b = filter(ctx, a, 'bandpass', hz, 1.54)
      b.frequency.setValueAtTime(hz, t)
      b.frequency.exponentialRampToValueAtTime(end, t + duration)
      n.connect(b)
      n.start(t)
      n.stop(t + duration + 0.03)
    } else {
      const o = ctx.createOscillator()
      o.type = shape
      o.frequency.setValueAtTime(hz, t)
      o.frequency.exponentialRampToValueAtTime(end, t + duration)
      o.connect(a)
      o.start(t)
      o.stop(t + duration + 0.015)
    }
  }
  music(t: number, beat: number, year: Course, c: Car) {
    // 134 bpm original score. Each crossing of the calendar changes the
    // upper notes and stereo position. Empty days leave a melodic rest.
    const bar = Math.floor(beat / 16),
      i = beat % 16,
      d = year.dayAt(c.s)
    const root = [41.203, 32.703, 36.708, 30.868, 41.203, 32.703, 48.999, 36.708][bar % 8]
    const echo = (f: number, a: number, len: number, p = 0) =>
      this.hit(t, f, a, len, 'triangle', f * 1.003, p, true)
    if (i % 2 === 0) {
      this.hit(t, 144, 0.41, 0.22, 'sine', 33, 0, true)
      this.hit(t, 2100, 0.105, 0.052, 'noise', 516, 0, true)
      this.hit(t + 0.099, root * (i === 6 ? 1.5 : 1), 0.221, 0.198, 'triangle', root, 0, true)
    }
    if (i % 4 === 2) {
      this.hit(t, 1880, 0.166, 0.18, 'noise', 649, 0.17, true)
      this.hit(t + 0.012, 2430, 0.105, 0.17, 'noise', 630, -0.23, true)
      this.hit(t, 210, 0.092, 0.1, 'sine', 162, 0, true)
    }
    if (i % 2 === 1) {
      this.hit(t, 9300, 0.086, 0.119, 'noise', 6900, i % 4 === 1 ? -0.48 : 0.48, true)
      this.hit(t, 2 * root, 0.114, 0.282, 'triangle', 2 * root, 0, true)
    }
    if (!i) {
      for (const partial of [4, 6, 9, 12]) echo(root * partial, 0.045, 3.18, ((partial % 3) - 1) * 0.34)
    }
    if (d.n) {
      const step = [0, 3, 7, 10, 12, 15, 19][(d.n + d.r) % 7]
      echo(root * 8 * 2 ** (step / 12), i % 3 ? 0.073 : 0.096, 0.394, (d.r - 3) * 0.218)
      if (i % 8 === 3) echo(root * 12, 0.046, 0.85, -0.63)
    }
  }
  private pass(c: Car, other: Car | undefined, t: number, rubbing = 0) {
    if (!other || other.finish || c.finish || Math.abs(other.s - c.s) > 54) {
      if (this.other) {
        set(this.other.motor.gain, 0, t, 0.045)
        set(this.other.rubber.gain, 0, t, 0.024)
      }
      return
    }
    // The other engine sits lower in the mix and crosses the stereo
    // field with the passing car. One quiet oscillator, only for live
    // races. Never start a second copy of the solo soundscape.
    if (!this.other) {
      const p = this.ctx.createStereoPanner()
      p.connect(this.engine)
      const filterNode = filter(this.ctx, p, 'lowpass', 1700, 0.64)
      // A soft, moving band of rubber noise can last through several
      // loaded ticks. One continuous source keeps it free of repeated attacks.
      const rubber = gain(this.ctx, p)
      const grit = filter(this.ctx, rubber, 'bandpass', 2400, 1.45)
      const source = this.ctx.createBufferSource()
      source.buffer = this.impact
      source.loop = true
      source.connect(grit)
      source.start(0, 0.53)
      this.other = {
        pan: p.pan,
        rubber,
        grit,
        motor: wave(
          this.ctx,
          filterNode,
          [0.42, 0.68, 0.46, 0.12, 0.52, 0.24, 0.08, 0.15, 0.2, 0.11, 0.05, 0.096],
        ),
      }
    }
    const g = gear(other.v),
      km = Math.abs(other.v) * 3.6
    const rpm = clamp((km - boundaries[g - 1]) / (boundaries[g] - boundaries[g - 1]))
    const side = other.u - c.u,
      gap = other.s - c.s
    const d = Math.hypot(gap, side)
    const shift = clamp(((c.v - other.v) * gap) / (4 + d), -32, 32)
    const pitch = mix(g === 1 ? 40 : 85, 126, rpm) * (1 + shift / 342)
    const volume =
      ((0.068 + 0.068 * clamp(other.accel / 10 + 0.32) + 0.025 * clamp(other.boost)) * smooth(54, 2, d)) /
      (1 + d * 0.046)
    set(this.other.pan, clamp(side / (2 + Math.abs(gap) * 0.44), -0.89, 0.89), t, 0.047)
    set(this.other.motor.hz, pitch, t, 0.045)
    set(this.other.motor.gain, volume, t, 0.049)
    const slip = clamp(Math.hypot(other.v - c.v, other.side - c.side) / 10)
    const pressure = clamp(rubbing * 1.5) * smooth(9, 5, d)
    const level = (0.145 + 0.14 * clamp(km / 200) + 0.235 * slip) * pressure
    if (pressure)
      set(this.other.grit.frequency, 1690 + 1600 * slip + 270 * Math.sin(c.dist * 1.73), t, 0.018)
    set(this.other.rubber.gain, level, t, level > 0 ? 0.013 : 0.03)
  }
  update(state: AudioState, t = this.ctx.currentTime) {
    const { intro, outro, c, on, music } = state
    const last = this.last
    const strike = state.strike
    if (on && strike && strike !== this.struck && strike.age < 0.12) {
      const { pan, power, scrub } = strike
      const p = pan * 0.67
      // Short rubber scrub and a lower suspension knock. Deliberately
      // drier and shorter than a hit against the Armco.
      const across = Math.abs(pan)
      const rasp = clamp(scrub / 7)
      this.hit(t, 2860, 0.63 * power, 0.08 + 0.06 * rasp, 'noise', 495 + 428 * across, p)
      this.hit(
        t,
        143 + 65 * across - 19 * power,
        0.73 * power,
        0.24 - 0.053 * across,
        'triangle',
        46,
        p * 0.73,
      )
      this.hit(t + 0.008, 858 + 327 * rasp, 0.45 * power, 0.18 + 0.16 * rasp, 'noise', 426, p)
      this.hit(t + 0.012, 389, 0.17 * power, 0.125, 'sine', 236, p)
    }
    this.struck = strike
    if (!on) {
      if (last.on) set(this.master.gain, 0, t, 0.026)
      last.on = false
      return
    }
    this.pass(c, intro >= GO ? state.rival : undefined, t, state.rubbing)
    const g = gear(c.v),
      km = Math.abs(c.v) * 3.6,
      u = clamp((km - boundaries[g - 1]) / (boundaries[g] - boundaries[g - 1]))
    const progress = (state.warmup?.seconds ?? intro) + c.ticks / 120 + outro
    const engineUp = smooth(3.77, 5.58, intro) * smooth(1.96, 0, outro)
    if (!last.on || last.ticks > c.ticks || intro < last.intro) {
      set(this.master.gain, 0.615, t, 0.045)
      last.intro = intro - 0.031
      last.g = g
      last.hits = c.hits
      last.charge = c.charge
      last.boost = c.boost
      last.beat = -1
      last.finish = c.finish
      last.s = c.s
      last.on = true
    }
    // Make space for the brief, directional knock without turning the
    // whole mix up. Restore the engine immediately after the suspension settles.
    const dip = strike ? 0.56 * strike.power * smooth(0.159, 0.023, strike.age) : 0
    set(
      this.engine.gain,
      engineUp * (1 - dip) * (state.score === undefined ? 1 : 0.673),
      t,
      dip ? 0.009 : 0.04,
    )
    set(this.song.gain, state.score ?? (music ? 0.533 : 0), t, 0.12)
    if (last.intro < 0.1 && intro >= 0.1) this.hit(t, 361, 0.17, 0.29, 'triangle', 805)
    if (last.intro < 1.48 && intro >= 1.48) {
      this.hit(t, 317, 0.26, 2.85, 'noise', 6420)
      this.hit(t, 76, 0.22, 2.93, 'sine', 174)
    }
    for (let i = 0; i < 5; i++) {
      const ts = LIGHT_ONE + LIGHT_STEP * i
      if (last.intro < ts && intro >= ts && intro < ts + 0.27) this.hit(t, 612, 0.23, 0.212, 'sine', 609)
    }
    if (last.intro < GO && intro >= GO) {
      this.hit(t, 1224, 0.236, 0.515, 'sine', 1224)
      this.hit(t, 2640, 0.21, 0.42, 'noise', 560)
    }
    const shift = g !== last.g
    if (shift && engineUp > 0.82) {
      this.hit(t, 246, 0.2, 0.138, 'noise', 86)
      this.hit(t, 119, 0.146, 0.08, 'sine', 76)
    }
    if (c.hits > last.hits) {
      const impact = 0.12 + 0.88 * Math.sqrt(c.impact)
      this.hit(t, 680, 0.465 * impact, 0.538, 'noise', 189, Math.sign(c.u) * 0.61)
      this.hit(t, 103, 0.39 * impact, 0.269, 'sine', 41)
    }
    // One quiet cue lets a driver keep looking at the exit as the meter turns lime.
    if (c.chargeUntil && last.charge < BOOST_CHARGE && c.charge >= BOOST_CHARGE)
      this.hit(t, 1319, 0.105, 0.18, 'sine', 1321)
    if (c.boost > last.boost + 0.45) {
      this.hit(t, 1440, 0.385, 0.55, 'noise', 7580)
      this.hit(t, 80, 0.19, 0.28, 'sine', 188)
    }
    if (c.finish && !last.finish) {
      for (const [i, f] of [392, 494, 587, 784].entries())
        this.hit(t + i * 0.115, f, 0.238, 1.31, 'triangle')
      this.hit(t, 200, 0.215, 0.692, 'noise', 6397)
    }
    if (Math.floor(c.s / 62) > Math.floor(last.s / 62) && c.v > 22) {
      this.hit(t, 370, 0.084, 0.29, 'noise', 108, Math.floor(c.s / 62) % 2 ? -0.57 : 0.57)
    }
    const beat = Math.floor(((c.ticks / 120) * 134) / 30 + 0.0001)
    if (music && state.score === undefined && intro >= GO && !c.finish && beat !== last.beat) {
      this.music(t, beat, state.t, c)
      last.beat = beat
    }
    const rev =
      intro < GO
        ? 25 +
          17 * smooth(5.4, GO, intro) +
          9 * Math.sin(progress * 10) +
          (state.warmup?.throttle ? smooth(5.28, 5.88, intro) * (24 + 3.6 * Math.sin(29 * progress)) : 0)
        : mix(g === 1 ? 27 : 79, 116, u)
    const speed = clamp(km / 280),
      load = clamp((c.v < 0 ? -c.accel : c.accel) / 11 + 0.35),
      slip = Math.abs(c.slip)
    const pitch = rev * (1 + 0.007 * Math.sin(progress * 21) + 0.0017 * Math.sin(progress * 45))
    const power = shift ? 0.06 : 0.21 + 0.118 * load + 0.073 * speed
    set(this.base.hz, pitch, t, 0.028)
    set(this.base.gain, power, t, 0.016)
    set(this.intake.hz, pitch * 0.989, t, 0.044)
    set(this.intake.gain, power * 0.44, t, 0.026)
    set(this.gearbox.hz, pitch * (c.v < 0 ? 10.9 : 6.91), t, 0.072)
    set(this.gearbox.gain, speed * (c.v < 0 ? 0.25 : 0.024), t)
    set(this.air.gain, 0.062 + 0.354 * speed, t, 0.11)
    set(this.skid.gain, 0.012 + 0.45 * slip + 0.32 * c.impact + (c.boost ? 0.171 : 0), t)
    set(this.band.frequency, 915 + 480 * slip + (c.boost ? 1150 : 0), t)
    set(this.tires.hz, 704 + 56 * Math.sin(progress * 47) + 177 * slip, t, 0.024)
    set(this.tires.gain, 0.054 * slip, t)
    set(this.boost.hz, 510 + 310 * clamp(c.boost), t, 0.08)
    set(this.boost.gain, c.boost ? 0.045 : 0, t)
    Object.assign(last, {
      intro,
      g,
      charge: c.charge,
      boost: c.boost,
      hits: c.hits,
      s: c.s,
      ticks: c.ticks,
      finish: c.finish,
    })
  }
}
let audio: AudioContext | undefined, motor: Synth | undefined
// The first synchronous device open can stall a live race on both screens.
// Chromium can build the graph silently and attach the default output
// asynchronously. Only do this on the driver's own Sound on action.
function openLiveAudio() {
  if (!('setSinkId' in AudioContext.prototype)) return false
  const options = { latencyHint: 'interactive', sinkId: { type: 'none' } } as const
  let ctx: AudioContext | undefined
  try {
    const output = new AudioContext(options) as AudioContext & { setSinkId(id: string): Promise<void> }
    ctx = output
    const device = output.setSinkId('')
    audio = output
    device
      .then(() => {
        if (audio !== output) return
        motor = new Synth(output)
        if (output.state === 'suspended') output.resume().catch(() => {})
      })
      .catch(() => {
        if (audio !== output) return
        output.close().catch(() => {})
        audio = undefined
        startAudio()
      })
    return true
  } catch {
    ctx?.close().catch(() => {})
    return false
  }
}
export function startAudio(live = false) {
  try {
    if (!audio) {
      if (live && openLiveAudio()) return
      audio = new AudioContext()
      motor = new Synth(audio)
    }
    if (audio.state === 'suspended') audio.resume().catch(() => {})
  } catch {}
}
export function soundFrame(s: AudioState) {
  motor?.update(s)
}
export function clickSound() {
  if (motor) {
    const t = motor.ctx.currentTime
    set(motor.master.gain, 0.58, t, 0.012)
    motor.hit(t, 624, 0.18, 0.185, 'triangle')
    motor.hit(t + 0.088, 936, 0.15, 0.26, 'sine')
  }
}
