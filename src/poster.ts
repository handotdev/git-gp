import { wordmark } from './identity.ts'
import { Vector2 } from 'three'
import { time } from './drive.ts'
import type { World } from './world.ts'
import type { Replay } from './replay.ts'
import { source, paper, ink, red, meter, acid } from './hud.ts'
import { clamp, palette } from './calendar.ts'
import { offset } from './course.ts'
const mono = '"IBM Plex Mono"',
  cond = 'Anton',
  sans = '"Inter Variable"'
export function graphic(world: World, replay: Replay, variant = 0, automated = false) {
  const el = document.createElement('canvas')
  const width = 1800,
    height = 2250
  el.width = width
  el.height = height
  const g = el.getContext('2d')!,
    W = 900,
    H = 1125
  g.scale(2, 2)
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    col = ink,
    font = mono,
    align: CanvasTextAlign = 'left',
    weight = 500,
    max = 810,
  ) {
    g.font = weight + ' ' + size + 'px ' + font
    g.fillStyle = col
    g.textAlign = align
    g.textBaseline = 'middle'
    g.fillText(s, x, y, max)
  }
  function rect(x: number, y: number, w: number, h: number, fill: string) {
    g.fillStyle = fill
    g.fillRect(x, y, w, h)
  }
  const t = world.track,
    { cal } = t,
    c = replay.result,
    small = cal.data.handle.length > 18
  const renderer = world.renderer,
    oldSize = renderer.getSize(new Vector2())
  const w = world.W,
    h = world.H,
    high = world.high
  const bay = t.crossings[0],
    anchor = bay
      ? bay.s + (bay.end - bay.s) * 0.64
      : cal.peak >= 0
        ? clamp(t.dayS(cal.peak) - 140, 80, t.length - 85)
        : t.length * 0.4
  const p = replay.at(replay.timeAt(anchor))
  const top = 116,
    base = 772
  rect(0, 0, W, H, paper)
  try {
    world.high = true
    world.resize(width, (base - top) * 2)
    world.frame(p)
    const camera = world.camera
    camera.up.set(0, 1, 0)
    const aim = t.at(p.s)
    const subject = offset(aim, p.u, 0.74)
    camera.position.copy(offset(aim, clamp(p.u + (variant ? 2.74 : -2.44), -7, 7), 1.825, -7.84))
    camera.fov = 44
    camera.near = 0.1
    camera.updateProjectionMatrix()
    camera.lookAt(subject.x + 1.58, subject.y + 0.252, subject.z - (variant ? 0.92 : -0.88))
    camera.rotateZ(variant ? -0.067 : 0.067)
    world.expose(p, undefined, 0.66)
    g.drawImage(renderer.domElement, 0, top, W, base - top)
  } finally {
    world.high = high
    world.resize(w, h, oldSize.x / w)
    world.frame(c, 7.5, 3.4)
  }
  // Timing ticket on warm stock. Keep type sharp at export resolution.
  const edge = 40
  wordmark(g, edge, 55, 61)
  text(automated ? 'DEMO DRIVER' : 'YEAR SPRINT', W - edge - 125, 51, 19, ink, mono, 'right')
  text(source(t).toUpperCase() + '  /  365 DAYS', W - edge - 125, 78, 13, ink, mono, 'right')
  g.save()
  g.translate(W - edge - 90, 36)
  g.transform(1, 0, -0.22, 1, 0, 0)
  rect(0, 0, 5, 47, red)
  rect(9, 0, 9, 47, red)
  rect(22, 0, 69, 47, red)
  text('07', 56, 26, 33, paper, cond, 'center')
  g.restore()
  const grad = g.createLinearGradient(0, top, 0, top + 284)
  grad.addColorStop(0, '#002723b9')
  grad.addColorStop(1, '#05282100')
  g.fillStyle = grad
  g.fillRect(0, top, W, 285)
  g.save()
  g.translate(edge, top + 80)
  g.transform(1, 0, -0.116, 1, 0, 0)
  text('@' + cal.data.handle, 0, 0, small ? 66 : 91, '#fffde8', cond, 'left', 400, 808)
  g.restore()
  const grad2 = g.createLinearGradient(0, base - 224, 0, base)
  grad2.addColorStop(0, '#06191300')
  grad2.addColorStop(0.47, '#092523dd')
  grad2.addColorStop(1, '#011f1ef6')
  g.fillStyle = grad2
  g.fillRect(0, base - 224, W, 224)
  text('FINISH', edge, base - 128, 17, acid)
  text(time(c.finish), edge - 1, base - 64, 88, paper, cond, 'left', 400)
  const splits = [
    ['DISTANCE', meter(t.length).toUpperCase()],
    ['TOP SPEED', Math.round(c.peak * 3.6) + ' KM/H'],
    ['BOOSTS', String(c.boosts).padStart(2, '0')],
  ]
  for (const [i, [label, metric]] of splits.entries()) {
    const x = [465, 629, 794][i]
    text(label, x, base - 73, 14, acid)
    text(metric, x, base - 39, 27, paper, cond, 'left', 400)
  }
  const q = 820 / 53,
    ty = 866
  text(
    cal.total.toLocaleString('en-US') + (cal.total === 1 ? ' contribution' : ' contributions'),
    edge,
    base + 40,
    23,
    ink,
    sans,
    'left',
    725,
    516,
  )
  text(cal.range.toUpperCase(), W - edge, base + 40, 15, ink, mono, 'right')
  let prev = -100
  for (const d of cal.months) {
    const x = edge + q * d.w
    if (x - prev < 38 || (d.id === 0 && cal.months[1].w < 3)) continue
    text(d.month.toUpperCase(), x, ty - 14, 11, '#354e44')
    prev = x
  }
  for (const d of cal.days) {
    g.fillStyle = palette[d.level]
    g.beginPath()
    g.roundRect(edge + d.w * q + 0.79, ty + d.r * q + 0.79, q - 1.58, q - 1.58, 1.55)
    g.fill()
  }
  g.beginPath()
  g.lineJoin = 'round'
  g.lineCap = 'round'
  for (let j = 0; j < replay.samples.length; j += 6) {
    const frame = replay.samples[j],
      p = offset(t.at(frame.s), frame.u)
    g.lineTo(W / 2 + (p.x / 88) * q, ty + q * (3.5 + p.z / 88))
  }
  g.strokeStyle = paper
  g.lineWidth = 4.75
  g.stroke()
  g.strokeStyle = red
  g.lineWidth = 2.6
  g.stroke()
  rect(edge, 1004, 820, 1, '#95aa99')
  const days = (count: number) => count + (count === 1 ? ' DAY' : ' DAYS')
  const facts = [
    [cal.active + (cal.active === 1 ? ' TOWER' : ' TOWERS'), 'ACTIVE DAYS'],
    [cal.streak ? days(cal.streak.length) : 'NO STREAK', 'LONGEST STREAK'],
    [cal.gaps.length ? days(cal.gaps[0].length) : 'NO GAPS', 'LONGEST BREAK'],
  ]
  for (const [i, [val, label]] of facts.entries()) {
    const x = edge + i * 213
    text(label, x, 1042, 13, '#465955')
    text(val, x, 1073, 24, ink, cond)
  }
  g.save()
  g.translate(704, 1040)
  g.transform(1, 0, -0.234, 1, 0, 0)
  for (let i = 0; i < 15; i++)
    for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) rect(i * 10.25, 10.25 * j, 10.25, 10.25, ink)
  g.restore()
  return el
}
