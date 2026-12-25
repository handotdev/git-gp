import { clamp, mix, smooth } from './calendar.ts'
import { offset } from './course.ts'
import { bodyYaw, type Car } from './drive.ts'
import type { World } from './world.ts'

export const angles = ['Chase', 'Onboard', 'Crane', 'Trackside'] as const
export type Angle = (typeof angles)[number]
// All cameras are attached to the same simulated car and banked centreline.
// This runs between World.stage and exposure, so reflections and the depth
// pass use the selected lens. There is no second copy of the city.
export function viewfinder(w: World, c: Car, mode: Angle, reduced: boolean) {
  if (mode === 'Chase') return 1
  const t = w.track,
    p = t.at(c.s),
    cam = w.camera,
    vertical = w.W < w.H
  const speed = reduced ? 0 : smooth(0, 87, c.v)
  const aim = (eye: ReturnType<typeof offset>, look: ReturnType<typeof offset>, fov: number, roll = 0) => {
    cam.position.copy(eye)
    cam.near = 0.055
    cam.up.set(0, 1, 0)
    cam.lookAt(look.x, look.y, look.z)
    cam.rotateZ(roll)
    cam.fov = fov
    cam.updateProjectionMatrix()
  }
  if (mode === 'Onboard') {
    // Over the driver's air intake. Blend the body yaw into the view,
    // preserving the down-track sightline as the rear steps out.
    const yaw = bodyYaw(c)
    const side = Math.sin(yaw),
      forward = Math.cos(yaw)
    // A portrait phone otherwise loses the car ahead as soon as it
    // moves one lane over. Widen this lens without turning the driver's
    // head or changing speed response as the other car passes.
    const wide = w.traffic ? smooth(0.94, 0.44, w.W / w.H) * 14 : 0
    const x = vertical ? -0.45 : -0.52
    const eye = offset(p, c.u + side * x, vertical ? 1.46 : 1.32, x * forward)
    const look = offset(t.at(c.s + 11), c.u + clamp(side * 5.2, -2.8, 2.8), vertical ? 0.44 : -0.42)
    aim(
      eye,
      look,
      (vertical ? 86 : 61) + wide + speed * 7,
      reduced ? 0 : -Math.atan(p.bank) * 0.86 - c.turn * 0.012,
    )
    return 1
  }
  if (mode === 'Crane') {
    const a = t.at(c.s - 14),
      b = t.at(c.s + 10)
    const eye = offset(a, c.u * 0.46 + 2.55, vertical ? 22 : 17.8)
    const target = offset(b, c.u * 0.64, 1.4)
    aim(eye, target, vertical ? 77 : 57)
    return 0.65
  }
  // Fixed flyby cameras alternate sides between marshal stations. Keep
  // their mounts inside the rail and above the halo, even on a recovery.
  const n = Math.floor(c.s / 103),
    station = n * 103 + 62
  const distance = Math.abs(c.s - station)
  const near = smooth(52, 3, distance)
  const mount = t.at(station),
    side = n % 2 ? 1 : -1
  if (station >= c.s) {
    w.city.update(1, c.s, w.high, true)
    w.visible(0, w.high, true)
  }
  const eye = offset(mount, side * 8.06, n % 3 === 0 ? 6.1 : 3.35)
  const look = offset(p, c.u, 0.74 + 0.39 * (1 - near), mix(1.47, 0, near))
  const fit = smooth(19, 3, Math.hypot(distance, c.u - side * 8.06))
  aim(eye, look, (vertical ? 23 : 16) + near * (vertical ? 35 : 22) + (vertical ? 43 : 36) * fit)
  return 0.04
}
