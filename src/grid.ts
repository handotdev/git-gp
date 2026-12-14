import { clamp, mix, smooth } from './calendar.ts'

// The director and the film editor use the same visual timeline. Stretch
// only the start signal in play, keeping camera cuts and replays repeatable.
export const LIGHT_ONE = 5.55
export const LIGHT_STEP = 0.32
export const GO = 7.5
const RED = LIGHT_ONE + 4 * LIGHT_STEP + 0.08
const INTERVAL = 0.49
const FULL = LIGHT_ONE + 4.25 * INTERVAL
const FADE = 0.72

export function gridPhase(seconds: number, duration: number) {
  if (seconds < LIGHT_ONE) return Math.max(0, seconds)
  if (seconds < FULL) return LIGHT_ONE + (seconds - LIGHT_ONE) * (LIGHT_STEP / INTERVAL)
  if (seconds >= duration - 1e-7) return GO
  return mix(RED, GO, clamp(1 - (duration - seconds) / FADE))
}

// Individual LEDs rise in sequence, then dim together. The exact same
// intensities drive the lens halos and the red glints on the bodywork.
export function startLights(phase: number, output: Float32Array) {
  const power = smooth(GO, RED, phase)
  for (let i = 0; i < 5; i++) {
    const on = LIGHT_ONE + i * LIGHT_STEP
    output[i] = power * smooth(on, on + 0.08, phase)
  }
}
