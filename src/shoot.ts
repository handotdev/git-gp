import { trackLabel } from './labels.ts'
/**
 * Shared by the in-game film studio and tools/record.mjs.
 * Time edits choose samples of two verified races. The clock, track, wake,
 * suspension, telemetry and relative positions always come from the game.
 */
import { smooth, mix, clamp, ease } from './calendar.ts'
import { unpack, Replay, msAt } from './replay.ts'
import { course, offset, type Course } from './course.ts'
import { Hud, paper, acid, fitLabel, meter, type Status } from './hud.ts'
import { time, gap, type Car } from './drive.ts'
import { editPlan } from './highlights.ts'
import { feature, proofGrid, runLength } from './feature.ts'
import { gridPhase, GO } from './grid.ts'
import type { World } from './world.ts'
type Shot = 'year' | 'drive' | 'turn' | 'pass' | 'suspension' | 'close' | 'sprint' | 'result' | 'loop'
export type Sample = {
  now: number
  intro: number
  outro: number
  shot: Shot
  q: number
  c: Car
  other?: Car
}
const letter = 'Anton',
  mono = '"IBM Plex Mono"'
const plate = '#04201ef2'
const tag = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col = plate) => {
  g.fillStyle = col
  g.beginPath()
  g.roundRect(x, y, w, h, 5)
  g.fill()
}
function closeCamera(w: World, s: Sample, featured: boolean) {
  const { c, other, q, shot } = s,
    t = w.track,
    cam = w.camera
  const portrait = w.W < w.H
  const p = t.at(c.s)
  const rival = other && Math.abs(c.s - other.s) < 21 ? other.u : c.u
  const U = (d: number, up: number, side: number) => offset(t.at(c.s + d), side, up)
  const aim = (eye: ReturnType<typeof U>, look: ReturnType<typeof U>, fov: number, roll = 0) => {
    cam.position.copy(eye)
    cam.near = 0.08
    cam.up.set(0, 1, 0)
    cam.lookAt(look.x, look.y, look.z)
    cam.rotateZ(roll)
    cam.fov = fov
    cam.updateProjectionMatrix()
  }
  if (shot === 'suspension') {
    const e = smooth(0, 1, q)
    // The chase camera streams only a few weeks behind the car. Open
    // the rear view for the flyby before making the shadow and sea passes.
    w.city.update(1, c.s, w.high, true)
    w.visible(0, w.high, true)
    // A low travelling camera inside the left rail, looking back at the driver.
    const eye = featured
      ? mix(-6.83, -1.8, e)
      : clamp(c.u + (c.u < 0 ? 1 : -1) * mix(5.5, 2.3, e), -7.7, 7.7)
    const pos = U(mix(13.6, portrait ? 10.88 : 7.49, e), mix(3.33, 0.72, e), eye)
    const target = U(
      0,
      1.27 + 1.26 * (1 - e) + (portrait ? 1.12 : 0),
      featured ? c.u - (portrait ? 1.67 - 0.16 * e : 1.18) : mix(c.u, rival, 0.25),
    )
    aim(pos, target, portrait ? 72 : 42, mix(-0.103, 0.056, q))
  } else if (shot === 'pass') {
    // Follow the overtaken car a little as it drops back towards the
    // lens. In portrait the nearest wheel can otherwise exit the frame.
    const vehicle = mix(c.u, rival, featured ? 0.49 : 0.34)
    const rear = portrait ? 14.37 : 10.15
    aim(
      U(
        -rear,
        2.5 + q * 0.45,
        clamp(vehicle + 0.62 - (featured ? 1.55 * smooth(0.13, 0.9, q) : 0), -7.85, 7.85),
      ),
      U(5.89, 1.58, vehicle - (featured ? 0.58 + (portrait ? 0.49 : 0.16) * smooth(0, 0.73, q) : 0.39)),
      portrait ? 71 : 55,
      -p.bank * 0.45,
    )
  } else if (shot === 'turn') {
    const rear = portrait ? 11.27 : 7.62
    aim(
      U(-rear, 2.99, clamp(c.u + 0.66, -7.85, 7.85)),
      U(12, 1.31, c.u * 0.75 - 0.45),
      portrait ? 71 : 57,
      -p.bank * 0.48,
    )
  } else if (shot === 'close') {
    aim(
      U(portrait ? -10.22 : -8.9, 2.33, c.u * 0.64 - (portrait ? 0.72 : 2.08)),
      U(12, 1.35, c.u * 0.67 + 0.32),
      portrait ? 69 : 51,
      -p.bank * 0.51,
    )
  } else if (shot === 'sprint' || (shot === 'result' && s.outro < 0.425)) {
    const separation = Math.abs(c.u - rival)
    const center = c.u + (rival - c.u) * clamp(3.35 / Math.max(6.7, separation))
    const d = portrait ? 13.85 + 2.02 * smooth(4, 6.8, separation) : 9.26
    const phase = shot === 'sprint' ? q : 1
    const { position, quaternion } = cam
    const normal = [position.clone(), quaternion.clone(), cam.fov] as const
    aim(
      U(-d, 2.62 + 0.58 * phase, center),
      portrait ? U(2.46, 1.98 + 0.22 * phase, center + 0.56) : U(9.26, 1.69, center),
      portrait ? 69 : 52,
      -p.bank * 0.44,
    )
    const blend = ease(0, 0.425, s.outro)
    position.lerp(normal[0], blend)
    quaternion.slerp(normal[1], blend)
    cam.fov = mix(cam.fov, normal[2], blend)
    cam.updateProjectionMatrix()
  }
}
function title(
  h: Hud,
  s: Sample,
  t: Course,
  target: number | undefined,
  bay: Course['crossings'][number] | undefined,
) {
  const { ctx: g, W, H } = h,
    portrait = W < H
  const xs = portrait ? W * 0.076 : W * 0.068
  const { shot } = s
  g.save()
  if (shot === 'result' && s.outro < 2.77) {
    const a = smooth(0.48, 0.73, s.outro) * smooth(2.77, 2.46, s.outro)
    const size = Math.min(portrait ? W * 0.16 : H * 0.115, 94)
    g.globalAlpha *= a
    const y = (portrait ? H * 0.237 : H * 0.272) - size * 0.11 * (1 - a)
    const photo = target !== undefined && Math.abs(target - s.c.finish) < 100 && s.c.finish !== target
    const w = size * (photo ? 3.78 : 4.78),
      x = (W - w) / 2
    tag(g, x, y - size * 1.21, w, size * 2.32)
    const first = photo ? 'PHOTO FINISH' : target === s.c.finish ? 'DEAD HEAT' : 'FINISH'
    const value = photo ? Math.abs(target - s.c.finish) + ' MS' : time(s.c.finish)
    const note = photo
      ? time(s.c.finish) + '   /   ' + time(target)
      : target
        ? gap(s.c.finish - target) + ' S  /  VS GHOST'
        : meter(t.length).toUpperCase() + '   /   ' + Math.round(s.c.peak * 3.6) + ' KM/H'
    h.text(first, W * 0.5, y - size * 0.867, size * 0.226, paper, 'center', mono, 600)
    h.text(value, W * 0.5, y - size * 0.036, size, acid, 'center', letter, 400, w * 0.914)
    h.text(note, W * 0.5, y + size * 0.765, size * 0.23, paper, 'center', mono, 500, w * 0.911)
  }
  if (shot === 'suspension') {
    const text = bay
      ? bay.length + ' DAYS OFF'
      : t.cal.active
        ? t.cal.active + (t.cal.active === 1 ? ' TOWER' : ' TOWERS')
        : 'OFFSHORE'
    const y = portrait ? H * 0.237 : H * 0.253,
      x = portrait ? W / 2 : xs
    const sz = portrait ? W * 0.132 : H * 0.096
    const wash = g.createLinearGradient(0, 0, portrait ? 0 : W * 0.55, portrait ? H * 0.52 : 0)
    wash.addColorStop(0, '#00151897')
    wash.addColorStop(0.57, '#00212050')
    wash.addColorStop(1, '#021a1d00')
    g.fillStyle = wash
    g.fillRect(0, 0, W, H)
    tag(g, 24, 24, portrait ? 155 : 192, 31)
    h.text(
      fitLabel(trackLabel(t.cal.data).toUpperCase(), portrait ? 22 : 29),
      24 + (portrait ? 155 : 192) / 2,
      40,
      13,
      paper,
      'center',
      mono,
      500,
      portrait ? 141 : 176,
    )
    g.shadowColor = '#001a17c0'
    g.shadowBlur = 9
    h.text(text, x, y, sz, paper, portrait ? 'center' : 'left', letter, 400, W * 0.85)
    const sub = bay
      ? Math.round(bay.end - bay.s) + ' M  /  SUSPENSION BRIDGE'
      : meter(t.length).toUpperCase() + '  /  YEAR SPRINT'
    const w = sz * 4.27,
      h2 = sz * 0.51,
      xx = portrait ? x - w / 2 : x,
      yy = y + sz * 0.717
    g.shadowBlur = 0
    tag(g, xx, yy, w, h2, acid)
    h.text(sub, xx + w * 0.5, yy + h2 * 0.53, sz * 0.239, plate, 'center', mono, 500, w - sz * 0.42)
  }
  g.restore()
}
export async function createCut(mode: string) {
  const cup = unpack((await (await fetch('/sundaze-race.gp')).text()).trim())
  const track = course(cup.tracks[0])
  const hero = new Replay(track, cup.b[0]),
    rival = new Replay(track, cup.a[0])
  return createFilm(hero, rival, mode === 'cut', true)
}
export type Film = ReturnType<typeof createFilm>
export function createFilm(hero: Replay, rival?: Replay, cut = true, featured = false, demoDriver = false) {
  const track = hero.track
  const finish = hero.result.finish / 1000
  const duration = cut ? feature.short : runLength(hero.result.finish)
  const shots = featured
    ? { launch: 0, turn: 17.97, pass: 32.51, flyby: 36.07, close: 70.66, bay: track.crossings[0] }
    : editPlan(hero, rival)
  function get(now: number): Sample {
    let intro = gridPhase(now, proofGrid),
      ms = Math.max(0, now - proofGrid) * 1000
    let outro = Math.max(0, now - proofGrid - finish)
    let shot: Shot = now < proofGrid ? 'year' : outro ? 'result' : 'drive',
      q = 0
    function take(from: number, to: number, clip: Shot, at: number, length = to - from) {
      shot = clip
      q = clamp((now - from) / (to - from))
      intro = GO
      outro = 0
      ms = (at + q * length) * 1000
    }
    if (cut) {
      if (now < 6.075) {
        shot = 'year'
        intro =
          now < 1.35
            ? now * 1.09
            : now < 5.175
              ? mix(1.4715, 5.54, (now - 1.35) / 3.825)
              : mix(5.54, GO, (now - 5.175) / 0.9)
        ms = 0
      } else if (now < 7.2) take(6.075, 7.2, 'drive', shots.launch, 1.65)
      else if (now < 9) take(7.2, 9, 'turn', shots.turn)
      else if (now < 10.8) take(9, 10.8, 'pass', shots.pass)
      else if (now < 12.6) take(10.8, 12.6, 'suspension', shots.flyby)
      else if (now < 13.5) take(12.6, 13.5, 'close', shots.close)
      else if (now < 15.3) take(13.5, 15.3, 'sprint', finish - 1.8)
      else if (now < 17.59) {
        take(15.3, 17.59, 'result', finish, 0)
        outro = Math.max(0.0001, 3.35 * q)
      } else {
        q = clamp((now - 17.59) / 0.357)
        shot = 'loop'
        intro = (1 - ease(0, 1, q)) * 1.47
        outro = 0
        ms = 0
      }
    }
    const sample = (r: Replay) => r.frame(Math.min(ms, hero.result.finish))
    const c = sample(hero),
      other = rival ? sample(rival) : undefined
    return { now, intro, outro, shot, q, c, other }
  }
  function init(
    world: World,
    W: number,
    H: number,
    layer: HTMLCanvasElement = document.querySelector('#hud')!,
    high = true,
  ) {
    const width = W < H ? 432 : 1280,
      height = (width * H) / W
    const hud = new Hud(layer, world)
    world.load(track)
    world.circuit.refresh()
    world.high = high
    world.resize(width, height, W / width)
    hud.resize(width, height, W / width)
    function render(now: number) {
      const s = get(now),
        { c, other, shot, outro, intro } = s
      const ambient = !cut && now < proofGrid ? now + GO - proofGrid : undefined
      world.stage(c, intro, outro, false, other, hero.trace, ambient)
      if (cut) closeCamera(world, s, featured)
      const moving = shot === 'suspension' ? 0.34 : 1
      world.expose(c, other, moving * smooth(12, 66, c.v) * smooth(0.31, 0, outro))
      const status: Status = {
        view: 'race',
        intro,
        outro,
        car: c,
        elapsed: msAt(c) / 1000,
        ghost: other,
        live: false,
        gap: rival?.gap(c),
        ghostName: 'Ghost',
        history: hero,
        touch: false,
        reduced: false,
        hover: -1,
        autogas: false,
        capture: true,
        loop: cut,
      }
      if (demoDriver && track.cal.data.origin !== 'demo') status.ghostName = 'CPU'
      if (cut && shot === 'suspension') {
        const g = hud.ctx
        g.clearRect(0, 0, width, height)
      } else hud.draw(status)
      if (cut) title(hud, s, track, rival?.result.finish, shots.bay)
      if (demoDriver && track.cal.data.origin !== 'demo' && intro >= GO && outro < 0.45) {
        const g = hud.ctx
        g.save()
        tag(g, width - 120, 18, 102, 26)
        hud.text('CPU DRIVER', width - 69, 31, 11, acid, 'center', mono, 500)
        g.restore()
      }
      return c
    }
    return render
  }
  return { track, rival, hero, duration, get, init }
}
