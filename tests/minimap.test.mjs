import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BLOCK, course, U } from '../src/course.ts'
import { GRID_BACK } from '../src/drive.ts'
import { Hud, red as soloRed } from '../src/hud.ts'
import { blueCar, redCar } from '../src/livery.ts'
import { raceYear } from '../src/race.ts'

const track = course(raceYear(null))
const bend = track.knots.reduce((a, b) => (Math.abs(a.k) > Math.abs(b.k) ? a : b)).s

// Record the actual stroked route and filled circles without a browser or a GPU.
function draw(seat, red, blue, width) {
  const dots = [],
    routes = []
  let path, circle
  const ctx = {
    beginPath() {
      path = []
      circle = undefined
    },
    moveTo: (x, y) => path.push([x, y]),
    lineTo: (x, y) => path.push([x, y]),
    arc: (x, y, radius, start, end) => (circle = { center: [x, y], radius, start, end }),
    fill() {
      if (circle) dots.push({ ...circle, color: this.fillStyle })
    },
    stroke() {
      if (path.length) routes.push({ path, color: this.strokeStyle })
      if (circle) dots.at(-1).stroke = this.lineWidth
    },
    roundRect() {},
    save() {},
    restore() {},
    closePath() {},
    fillText() {},
    fillRect() {},
  }
  const hud = new Hud({ getContext: () => ctx }, { track })
  const car = { s: seat ? blue : red }
  const rival = seat ? red : blue
  const ghost = rival === undefined ? undefined : { s: rival }
  const friend = seat === null ? undefined : { seat }
  hud.mini({ friend, car, ghost }, car, track, 20, 60, width, width / 8.2, true)
  return { dots, routes }
}

test('both seats see Blue under Red at their true positions, including through a pass', () => {
  for (const width of [152, 272, 276]) {
    const [{ radius, stroke }] = draw(0, bend, bend + 800, width).dots
    for (const gap of [-800, -140, -5, 0, 5, 140, 800]) {
      const red = draw(0, bend, bend + gap, width)
      const blue = draw(1, bend, bend + gap, width)
      const { dots } = red
      assert.deepEqual(dots, blue.dots)
      assert.deepEqual(
        dots.map((d) => d.color),
        [blueCar, redCar],
      )
      const [b, r] = dots
      assert.ok(Math.abs(b.end - b.start - (r.end - r.start)) < 1e-8, 'equal visible arcs')
      if (!gap) {
        assert.equal(r.end - r.start, Math.PI)
        assert.equal(Math.sin((r.start + r.end) / 2), -1, 'Red takes the upper half')
        assert.equal(Math.sin((b.start + b.end) / 2), 1, 'Blue takes the lower half')
      } else if (Math.abs(gap) === 800) {
        assert.ok(Math.abs(r.end - r.start - 2 * Math.PI) < 1e-8, 'separate dots are full circles')
      }
      for (const [i, s] of [bend + gap, bend].entries()) {
        const p = track.at(s)
        assert.equal(dots[i].radius, radius, 'both cars keep the same size at every gap')
        assert.equal(dots[i].stroke, stroke)
        const [x, y] = dots[i].center
        assert.ok(Math.abs(x - (20 + ((U(p.x) + 0.5) * width) / 53)) < 1e-8)
        assert.ok(Math.abs(y - (60 + ((p.z / BLOCK + 3.5) * width) / 8.2 / 7)) < 1e-8)
        for (const { routes } of [red, blue]) {
          assert.ok(routes.some(({ path }) => path.some(([a, b]) => a === x && b === y)))
        }
      }
    }
  }
})

test('each progress line ends at its own car, with the solo ghost kept distinct', () => {
  const red = draw(0, bend, bend + 100, 276)
  const blue = draw(1, bend, bend + 100, 276)
  assert.notEqual(red.routes[0].color, blue.routes[0].color)
  assert.deepEqual(red.routes[0].path.at(-1), red.dots[1].center)
  assert.deepEqual(blue.routes[0].path.at(-1), blue.dots[0].center)

  const solo = draw(null, bend, undefined, 276)
  assert.equal(solo.dots.length, 1)
  assert.equal(solo.dots[0].color, soloRed)
  const ghost = draw(null, bend, bend + 100, 276)
  assert.deepEqual(ghost.dots[1], solo.dots[0])
  assert.notEqual(ghost.dots[0].color, blueCar)
})

test('reversing off the grid and rolling past the finish keep the dots on the endpoints', () => {
  for (const seat of [0, 1]) {
    const { dots } = draw(seat, GRID_BACK, track.length + 65, 276)
    assert.deepEqual(dots, draw(seat, 0, track.length, 276).dots)
  }
})
