import { clamp, smooth } from './calendar.ts'

// Convert a digital edge to a short steering sweep at the fixed 120 Hz
// input clock. Use the full throw for held turns. Unwind faster on lifts
// and direction changes so a quick correction does not fight the driver.
// The resulting rack commands go onto the tape, preserving existing laps.
export function steeringStep(current: number, demand: number, speed: number) {
  const step = demand === 0 || current * demand < 0 ? 1 / 3 : 1 / (4 + 3 * smooth(25, 72, Math.abs(speed)))
  const next = current + clamp(demand - current, -step, step)
  return Math.abs(next - demand) < 1e-6 ? demand : next
}
