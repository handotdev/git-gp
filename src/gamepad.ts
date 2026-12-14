import { clamp } from './calendar.ts'
import { idle } from './drive.ts'

// Standard mapping only. Clamp stick noise and give the centre extra
// travel. The same replay codec quantizes all steering to fifteen levels.
export function readPad(pad: Pick<Gamepad, 'buttons' | 'axes'>, previous: number) {
  const down = (n: number) => pad.buttons[n]?.pressed || pad.buttons[n]?.value > 0.16
  const x = clamp(pad.axes[0] || 0, -1, 1)
  const magnitude = clamp((Math.abs(x) - 0.119) / 0.84)
  const dpad = +down(15) - +down(14)
  const turn = dpad || Math.sign(x) * magnitude * (0.71 + 0.29 * magnitude)
  let mask = 0
  for (const n of [1, 2, 3, 4, 9]) if (down(n)) mask |= 1 << n
  const edge = mask & ~previous
  const pressed = (n: number) => !!(edge & (1 << n))
  const controls = {
    turn,
    gas: down(7) || down(12),
    brake: down(6) || down(13),
    drift: down(0),
    reset: pressed(1),
  }
  return { controls, mask, restart: pressed(2), camera: pressed(3), pause: pressed(9) }
}

export class Pad {
  connected = false
  active = false
  mask = 0
  get mirror() {
    return !!(this.mask & (1 << 4))
  }
  controls = idle()
  clear() {
    this.connected = this.active = false
    this.mask = 0
    this.controls = idle()
  }
  poll() {
    let pad: Gamepad | undefined
    try {
      for (const p of navigator.getGamepads()) {
        if (p?.connected && p.mapping === 'standard') {
          pad = p
          break
        }
      }
    } catch {}
    if (!pad) {
      if (this.connected) this.clear()
      return
    }
    const sample = readPad(pad, this.mask)
    this.controls = sample.controls
    this.mask = sample.mask
    this.connected = true
    this.active ||=
      !!this.mask || this.controls.gas || this.controls.brake || !!this.controls.turn || this.controls.drift
    return sample
  }
}
