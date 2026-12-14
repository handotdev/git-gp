import { smooth } from './calendar.ts'

// The director and the film editor use the same visual timeline. Stretch
// only the start signal in play, keeping camera cuts and replays repeatable.
export const LIGHT_ONE = 5.55
export const LIGHT_STEP = 0.32
export const GO = 7.5
const RED = LIGHT_ONE + 4 * LIGHT_STEP + 0.08
const INTERVAL = 0.49
const FULL = LIGHT_ONE + 4.25 * INTERVAL

export function gridPhase(seconds: number, duration: number) {
  if (seconds < LIGHT_ONE) return Math.max(0, seconds)
  if (seconds < FULL) return LIGHT_ONE + (seconds - LIGHT_ONE) * (LIGHT_STEP / INTERVAL)
  return seconds >= duration - 1e-7 ? GO : RED
}

// All five lamps, halos and paint reflections cut out on the start tick.
// Check GO here too, since short films sample the director timeline directly.
export function startLights(phase: number, output: Float32Array) {
  if (phase >= GO) {
    output.fill(0)
    return
  }
  for (let i = 0; i < 5; i++) {
    const on = LIGHT_ONE + i * LIGHT_STEP
    output[i] = smooth(on, on + 0.08, phase)
  }
}
