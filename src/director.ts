import * as T from 'three'
import { clamp, mix, smooth, ease } from './calendar.ts'
import { offset, type Course } from './course.ts'
import type { Car } from './drive.ts'
export function paperWidth(w: number, h: number) {
  return Math.min(w * (w < 600 ? 0.923 : 0.858), h * 2.32)
}
// The finish is a small, unlabelled calendar under the lap time.
// Give each week an integral pitch where there's room for that precision.
export function finishWidth(w: number, h: number) {
  const available = Math.min(w * 0.88, h * 0.9, clamp(w * 0.42, 530, 636))
  return available < 424 ? available : Math.floor(available / 53) * 53
}
type Pose = [number, number, number, number, number, number, number]
/** Shape-preserving cubic Hermite interpolation. End tangents are zero. */
function hermite(keys: Pose[], t: number) {
  let i = 0
  while (i + 2 < keys.length && keys[i + 1][0] < t) i++
  const a = keys[i],
    b = keys[i + 1],
    len = b[0] - a[0],
    u = clamp((t - a[0]) / len)
  function coord(j: number) {
    function slope(n: number) {
      return (keys[n + 1][j] - keys[n][j]) / (keys[n + 1][0] - keys[n][0])
    }
    function tangent(n: number) {
      if (n === 0 || n === keys.length - 1) return 0
      const a = slope(n - 1),
        b = slope(n)
      return a * b > 0 ? (2 * a * b) / (a + b) : 0
    }
    return (
      mix(a[j], b[j], u * u * (3 - 2 * u)) + u * (1 - u) * len * ((1 - u) * tangent(i) - u * tangent(i + 1))
    )
  }
  return [new T.Vector3(coord(1), coord(2), coord(3)), new T.Vector3(coord(4), coord(5), coord(6))]
}
const worldUp = new T.Vector3(0, 1, 0)
export function direct(
  camera: T.PerspectiveCamera,
  c: Car,
  t: Course,
  width: number,
  height: number,
  intro: number,
  outro: number,
  reduced: boolean,
  compact = false,
  rival?: { s: number; u: number },
  lowSigns: readonly number[] = [],
) {
  // End the paired approach on a steady two-lane frame before the
  // first lamp comes on. Solo camera and replay timelines stay intact.
  if (rival && intro < 5.8 && !outro) intro += 0.54 * smooth(3.35, 5.26, intro)
  const p = t.at(c.s),
    speed = clamp(c.v / 78)
  const asp = width / height,
    v = clamp(1 / asp - 0.65)
  // Keep a readable pair in the start shot, especially in portrait.
  // On the road the camera belongs to the driver. Ease toward the
  // other lane only while the cars are actually alongside one another.
  const across = (rival?.u ?? c.u) - c.u
  const along = (rival?.s ?? c.s) - c.s
  const start = rival ? smooth(38, 0, c.dist) : 0
  const alongside = rival ? smooth(19, 1, Math.abs(along)) * smooth(8.2, 4, Math.abs(across)) : 0
  const pair = Math.max(start, alongside)
  // A steady lens still needs room for two adjacent cars. Keep the
  // framing fixed as the opponent moves in and out of range, with a
  // smaller share of the lateral movement and no impact kick or roll.
  const framing = reduced ? 1 : pair
  const narrow = smooth(1.75, 0.55, asp)
  const pan = across * pair * mix((0.16 + 0.33 * narrow) * (reduced ? 0.78 : 1), 0.5, start)
  const fov =
    53 +
    v * 12 +
    (reduced ? 0 : 8 * speed + 3 * smooth(0, 0.44, c.boost)) +
    (rival ? (reduced ? 6.5 : 5.5 - 2.5 * Math.max(speed, narrow)) + 4.6 * narrow : 0)
  const stretch = rival ? clamp((1 / asp - 0.85) * 2.56, 0, 7) : 0
  const extra = rival
    ? 0.43 + (1 - narrow) * 0.98 + stretch * (0.67 + 0.33 * framing) + (reduced ? 0.55 * narrow : 0)
    : 0
  // The beam above the five lights clears the road by 4.825 m. Bring
  // the phone lens up gently after the start, easing it back down before
  // the low month panels at a bridge. Keep the wider view through a rub.
  const reach = 7.25 + 1.05 * speed + v * 1.9 + extra
  let ceiling = 5.25
  if (rival) {
    const eye = c.s - reach
    let distance = Math.abs(eye - 10)
    for (const s of lowSigns) distance = Math.min(distance, Math.abs(eye - s))
    ceiling = mix(3.83, ceiling, reduced ? 0 : smooth(28, 110, distance))
  }
  const elevation = 2.58 + 0.56 * speed + 0.46 * v + extra * 0.42 + (rival ? 0.54 * narrow : 0)
  const alt = Math.min(elevation, ceiling)
  const back = reach + (elevation - alt) * 0.14
  const q = t.at(c.s - back),
    a = t.at(c.s + 12 + c.v * 0.13)
  const pos = offset(q, (c.u + pan) * 0.945, alt)
  // Signs stay level on banked roads. Reserve space under their outer
  // edge even with the car pressed against the high side of the rail.
  if (rival) pos.y = Math.min(pos.y, q.y + ceiling + 0.12)
  const look = offset(
    a,
    (c.u + pan) * 0.78 + 1.22 * c.slip,
    1.25 + v * 0.3 - (rival ? 0.77 * (1 - narrow) : 0) - extra * 0.065,
  )

  if (rival && narrow > 0) {
    // Bend the sightline back through the pair on a narrow phone. A far
    // look target alone can leave the entire near lane off screen.
    const focus = offset(p, c.u + pan)
    const scale =
      Math.hypot(look.x - pos.x, look.z - pos.z) / Math.max(1, Math.hypot(focus.x - pos.x, focus.z - pos.z))
    const axis = narrow * (0.51 + 0.36 * framing)
    look.x = mix(look.x, pos.x + (focus.x - pos.x) * scale, axis)
    look.z = mix(look.z, pos.z + (focus.z - pos.z) * scale, axis)
  }
  const grid = compact ? finishWidth(width, height) : paperWidth(width, height)
  const d0 = (53 * 88 * width) / grid / (2 * Math.tan((54 * Math.PI) / 360) * asp)
  const roll = reduced ? 0 : -p.bank * 0.46
  if (outro > 0 || (intro < 5.8 && !(reduced && intro >= 5.5))) {
    const bx = t.at(0).x,
      bz = t.at(0).z,
      by = t.at(0).y
    const ex = t.at(t.length).x,
      ez = t.at(t.length).z,
      ey = t.at(t.length).y
    const overview: Pose = [1.45, 0, d0, 0, 0, 0, 0]
    const chase: Pose = [5.8, pos.x, pos.y, pos.z, look.x, look.y, look.z]
    const f = clamp((d0 / 3300) ** 0.46, 0.81, 1.64)
    const opening: Pose[] = [
      overview,
      [2.12, -195, 2220 * f, 618 * f, -60, 0, 0],
      [2.79, -1450, 985 * f, 932 * f, -803, 18, 0],
      [3.35, bx - 99, 456 * f, 465 * f, -1605, 32, -6],
      [3.82, bx - 192, 202 * f, 63, -1915, 32, -33],
      [4.17, bx - 130, 78, bz + 2, -2074, 13, bz],
      [4.61, bx - 59, by + 8, bz - 5.6, bx + 57, by + 2, bz - 3],
      [4.99, bx - 26, by + 1.49, bz - 6.3, bx + 22, by + 0.85, bz],
      [5.32, bx - 13, by + 2.04, bz - 2.75, bx + 15, by + 1.2, bz],
      chase,
    ]
    // In the results layout the grid starts at mid-screen. Move both the
    // camera and its target so the final projection stays square.
    const z = compact ? -3.5 * 88 : 0
    const closing: Pose[] = [
      [0, ...chase.slice(1)] as Pose,
      [0.46, ex - 16, ey + 12, ez + 1, ex + 5, ey + 1, ez],
      [1, ex - 48, ey + 194, ez + 27, ex - 36, ey, ez],
      [1.58, ex - 262, 623 * f, 265 * f, ex - 421, 0, 0],
      [2.32, 1202, 1360 * f, 596 * f, 1021, 0, 0],
      [3.28, 0, d0, z, 0, 0, z],
    ]
    const [eye, target] = hermite(outro ? closing : opening, outro || intro)
    camera.position.copy(eye)
    // Blend the overhead 'north' direction into a level horizon.
    const flat = outro ? ease(0.57, 1.25, outro) : ease(3.3, 1.75, intro)
    camera.up.set(0, 1 - flat, -flat).normalize()
    camera.lookAt(target)
    const chaseAmount = outro ? ease(0.7, 0, outro) : ease(3.56, 5.8, intro)
    camera.rotateZ(roll * chaseAmount)
    camera.fov = mix(54, fov, chaseAmount)
    camera.near = mix(0.115, 30, smooth(100, 1200, eye.y))
  } else {
    camera.position.copy(pos)
    camera.up.copy(worldUp)
    camera.lookAt(look.x, look.y, look.z)
    camera.rotateZ(roll)
    camera.fov = fov
    camera.near = 0.115
  }
  camera.far = Math.max(11200, d0 * 1.7)
  camera.updateProjectionMatrix()
}
