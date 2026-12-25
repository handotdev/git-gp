import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { demo } from '../src/calendar.ts'
import { grid } from '../src/contact.ts'
import { course, offset } from '../src/course.ts'
import { direct } from '../src/director.ts'
import { GO } from '../src/grid.ts'

const track = course(demo())
const sizes = [
  [320, 568],
  [390, 844],
  [375, 930],
  [844, 390],
  [1366, 768],
]

test('both lanes see five lamps and pass below the crossbeam in portrait and landscape', () => {
  const beam = track.at(10)
  for (const [w, h] of sizes)
    for (const side of [0, 1])
      for (const reduced of [true, false]) {
        const cam = new PerspectiveCamera(53, w / h)
        const [me, rival] = grid(side).cars
        direct(cam, me, track, w, h, 7.4, 0, reduced, false, rival)
        cam.updateMatrixWorld()
        for (let i = -2; i <= 2; i++) {
          const pt = new Vector3().copy(offset(beam, i * 1.17, 6.04, -1)).project(cam)
          assert(Math.abs(pt.x) < 0.9 && pt.y >= 0 && pt.y < 0.95 && pt.z < 1)
        }
        // The lens used to pass through the underside at about 22 m.
        for (let s = 0; s <= 36; s += 0.2) {
          me.s = me.dist = rival.s = s
          me.v = Math.sqrt(34 * s)
          direct(cam, me, track, w, h, GO, 0, reduced, false, rival)
          const x = cam.position.x - beam.x,
            z = cam.position.z - beam.z
          const along = x * Math.cos(beam.yaw) + z * Math.sin(beam.yaw)
          if (Math.abs(along) < 2) assert(beam.y + 6.04 - 2.43 / 2 - cam.position.y > 0.6)
        }
      }
})

test('the banked outside lane clears even the low month signs near bridge towers', () => {
  // A level panel starts 4.4865 m above the road centre. The high side
  // of the road can lift the camera by another 85 cm.
  for (const sign of [-1, 1])
    for (const [w, h] of sizes) {
      const bank = 0.119 * sign
      const straight = { at: (s) => ({ s, x: s, y: 2, z: 0, bank, yaw: 0, grade: 0 }) }
      const cam = new PerspectiveCamera(53, w / h)
      const [me, rival] = grid().cars
      me.u = 7.2 * sign
      rival.u = 4.9 * sign
      me.v = 84
      let tested = 0
      for (let s = 350; s <= 405; s += 0.25) {
        me.s = me.dist = rival.s = s
        direct(cam, me, straight, w, h, GO, 0, false, false, rival, [370])
        if (Math.abs(cam.position.x - 370) < 2) {
          assert(cam.position.y < 2 + 4.1)
          tested++
        }
      }
      assert(tested > 10)
    }
})
