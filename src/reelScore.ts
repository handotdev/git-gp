// A continuous 40-beat mix for the 18 s short. The engine follows the
// replay edit. The sequencer stays in tempo across jumps in the race clock.
import { smooth, rnd } from './calendar.ts'
import { Synth } from './sound.ts'
import type { Course } from './course.ts'
import type { Sample, Film } from './shoot.ts'

const step = 0.225
const note = (key: number) => 440 * 2 ** ((key - 69) / 12)
export function score(m: Synth, t: Course, get: (now: number) => Sample, from = 0) {
  m.echo.delayTime.value = step * 1.5
  const voice = (time: number, key: number, a: number, len: number, pan = 0, cents = 0) => {
    const f = note(key) * 2 ** (cents / 1200)
    m.hit(time, f, a, len, 'triangle', f * 0.998, pan, true)
  }
  // Air accelerating into an edit, then hitting the other side of the
  // stereo field. The band is narrow enough to leave space for the engine.
  function sweep(start: number, end: number, strength: number, pan: number) {
    const ctx = m.ctx,
      s = start - from,
      e = end - from
    if (s < 0) return
    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter()
    noise.buffer = m.impact
    noise.loop = true
    filter.type = 'bandpass'
    filter.Q.value = 1.2
    filter.frequency.setValueAtTime(175, s)
    filter.frequency.exponentialRampToValueAtTime(5500, e)
    filter.frequency.exponentialRampToValueAtTime(733, e + 0.23)
    const stereo = ctx.createStereoPanner()
    stereo.pan.setValueAtTime(-pan, s)
    stereo.pan.linearRampToValueAtTime(pan, e + 0.14)
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(0, s)
    envelope.gain.linearRampToValueAtTime(strength, e)
    envelope.gain.exponentialRampToValueAtTime(0.001, e + 0.38)
    noise.connect(filter).connect(envelope).connect(stereo).connect(m.song)
    noise.start(s)
    noise.stop(e + 0.4)
  }
  for (const [a, b, g, p] of [
    [0.7, 1.35, 0.17, 0.35],
    [2.26, 3.6, 0.26, -0.41],
    [3.92, 4.56, 0.62, 0.7],
    [5.61, 6.075, 0.195, -0.7],
    [6.38, 7.2, 0.26, -0.6],
    [9.56, 10.02, 0.52, -0.93],
    [10.48, 10.8, 0.24, 0.6],
    [12.23, 12.6, 0.32, -0.4],
    [14.57, 15.3, 0.46, 0.53],
    [15.5, 16.7, 0.2, 0.63],
  ])
    sweep(a, b, g, p)
  const chord = [
    [40, 47, 54, 59],
    [36, 43, 52, 59],
    [31, 43, 50, 59],
    [38, 45, 54, 57],
    [33, 45, 52, 60],
  ]
  for (let i = 0; i < 80; i++) {
    const now = i * step,
      sec = now - from
    if (sec < 0) continue
    const n = i % 8,
      bar = Math.floor(i / 8)
    const [bass, fifth, mid, high] = chord[[0, 1, 2, 3, 0, 1, 2, 4, 3, 2][bar]]
    const hit = (hz: number, a: number, len: number, end: number) =>
      m.hit(sec, hz, a, len, 'sine', end, 0, true)
    const sand = (time: number, hz: number, a: number, len: number, dest: number, p: number) =>
      m.hit(time, hz, a, len, 'noise', dest, p, true)
    if (!n || i === 6) {
      const level = bar < 3 ? 0.77 : 1
      const bank = i === 6 ? chord[0] : [bass, fifth, mid, high]
      for (const [j, k] of bank.entries()) {
        voice(sec + j * 0.009, k, level * (j === 0 ? 0.159 : 0.096), 2.55, j % 2 ? -0.69 : 0.69, -4)
        voice(sec + j * 0.014, k, level * 0.053, 2.219, j % 2 ? 0.802 : -0.802, 6)
      }
    }
    if (i < 8) {
      if ([0, 2, 3, 5, 6].includes(i)) {
        voice(sec, [64, 64, 71, 74, 72, 71, 67][i], 0.141, 0.94, -0.49 + 0.18 * i)
        hit(191, 0.31, 0.21, 53)
      }
      continue
    }
    if (i >= 68) {
      if (i === 68 || i === 72) hit(135, 0.521, 0.645, 39)
      if (i === 71 || i === 76) voice(sec, i === 71 ? 74 : 71, 0.16, 1.49, 0.4)
      continue
    }
    // Half-time during the flight, then four to the floor at launch.
    const strength = i < 20 ? 0.79 : i < 26 ? 0.61 : 1
    if ((i < 20 ? n % 4 === 0 : n % 2 === 0) || i === 27) {
      hit(181, 0.64 * strength, 0.227, 36)
      hit(294, 0.16 * strength, 0.066, 61)
      sand(sec, 3118, 0.169 * strength, 0.066, 904, 0)
    }
    if (n % 4 === 2 && i > 14) {
      hit(211, 0.203, 0.154, 152)
      sand(sec, 2205, 0.28, 0.19, 1418, 0.34)
      sand(sec + 0.012, 2994, 0.21, 0.157, 589, -0.41)
    }
    if (i % 2) {
      sand(sec, 9144, 0.144 * strength, 0.121, 6686, n === 1 || n === 5 ? 0.56 : -0.56)
      if (n === 7 && i >= 24) sand(sec + 0.1125, 8823, 0.119, 0.119, 5877, 0.39)
    }
    if (n === 0 || n === 3 || n === 4 || n === 7 || i === 27) {
      const root = n === 7 ? bass + 7 : bass
      voice(sec + 0.027, root - 12, 0.392 * strength, 0.37)
      voice(sec + 0.028, root, 0.159 * strength, 0.369, -0.026)
    }
    const day = t.dayAt(get(now).c.s)
    if (i >= 27 && day.n && [0, 1, 3, 5, 6].includes(n)) {
      const degree = [0, 3, 7, 10, 12][(day.n + day.r) % 5]
      voice(sec, 64 + degree, 0.132, 0.352, (0.83 * (day.r - 3)) / 3)
      voice(sec + 0.004, 52 + degree, 0.076, 0.372, -0.57)
    } else if (i >= 27 && !day.n && n % 2 === 0) {
      voice(sec, high + 12, 0.087, 1.28, rnd(i) * 1.6 - 0.8)
    }
    if (i >= 8 && i < 24)
      voice(sec, [mid, high, mid + 12, high + 7][n % 4], 0.103, 0.498, n % 2 ? 0.39 : -0.46)
  }
}
export const scoreLevel = (now: number) => 0.94 - 0.164 * smooth(5.07, 5.35, now) * smooth(6.24, 6, now)
export async function soundtrack(film: Film) {
  const context = new OfflineAudioContext(2, film.duration * 48000, 48000)
  const synth = new Synth(context)
  score(synth, film.track, film.get)
  for (let i = 0; i < film.duration * 60; i++) {
    const now = i / 60,
      f = film.get(now)
    synth.update(
      {
        intro: f.intro,
        outro: f.outro,
        c: f.c,
        t: film.track,
        music: true,
        score: scoreLevel(now),
        on: now < film.duration - 0.173,
      },
      now,
    )
  }
  return context.startRendering()
}
