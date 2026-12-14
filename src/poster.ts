import { circuitName } from './labels.ts'
import { wordmark } from './identity.ts'
import { Vector2 } from 'three'
import { time } from './drive.ts'
import type { World } from './world.ts'
import { Replay, type Cup } from './replay.ts'
import { red, meter } from './hud.ts'
import { clamp, palette } from './calendar.ts'
import { course, offset } from './course.ts'

const ink = '#101b17'
const size = 900
function drawTrack(g: CanvasRenderingContext2D, replay: Replay, y: number, pitch: number, sheet: string) {
  const track = replay.track
  const x = (size - 53 * pitch) / 2
  for (const d of track.cal.days) {
    g.fillStyle = palette[d.level]
    g.beginPath()
    g.roundRect(x + d.w * pitch + 0.9, y + d.r * pitch + 0.9, pitch - 1.8, pitch - 1.8, 1.65)
    g.fill()
  }
  g.beginPath()
  g.lineJoin = 'round'
  g.lineCap = 'round'
  for (let j = 0; j < replay.samples.length; j += 6) {
    const frame = replay.samples[j]
    const p = offset(track.at(frame.s), frame.u)
    g.lineTo(size / 2 + (p.x / 88) * pitch, y + pitch * (3.5 + p.z / 88))
  }
  g.strokeStyle = sheet
  g.lineWidth = 5.7
  g.stroke()
  g.strokeStyle = red
  g.lineWidth = 3.2
  g.stroke()
}

// Photograph the actual replay at a crossing or near the tallest tower.
// Restore the finish camera in the same frame, including its hit targets.
function photograph(g: CanvasRenderingContext2D, world: World, replay: Replay, height: number) {
  const { track: t } = replay
  const { cal } = t
  const { renderer, W, H, high, compact } = world
  const oldSize = renderer.getSize(new Vector2())
  const bay = t.crossings[0]
  const anchor = bay
    ? bay.s + (bay.end - bay.s) * 0.64
    : cal.peak >= 0
      ? clamp(t.dayS(cal.peak) - 140, 80, t.length - 85)
      : t.length * 0.4
  const p = replay.at(replay.timeAt(anchor))
  try {
    world.high = true
    world.resize(size * 2, height * 2)
    world.frame(p)
    const camera = world.camera
    camera.up.set(0, 1, 0)
    const aim = t.at(p.s)
    const subject = offset(aim, p.u, 0.74)
    camera.position.copy(offset(aim, clamp(p.u - 2.44, -7, 7), 1.825, -7.84))
    camera.fov = 44
    camera.near = 0.1
    camera.updateProjectionMatrix()
    camera.lookAt(subject.x + 1.58, subject.y + 0.252, subject.z + 0.88)
    camera.rotateZ(0.067)
    world.expose(p, undefined, 0.66)
    g.drawImage(renderer.domElement, 0, 0, size, height)
  } finally {
    world.high = high
    world.resize(W, H, oldSize.x / W)
    world.frame(replay.result, 7.5, 3.4, false, undefined, replay.trace, undefined, compact)
  }
  const grad = g.createLinearGradient(0, 0, 0, 220)
  grad.addColorStop(0, '#031410b8')
  grad.addColorStop(1, '#03141000')
  g.fillStyle = grad
  g.fillRect(0, 0, size, 220)
  wordmark(g, 48, 65, 71, '#fff')
}

export function graphic(
  world: World,
  replay: Replay,
  cup: Cup,
  slot: 'a' | 'b',
  leg: number,
  driver?: string,
) {
  const el = document.createElement('canvas')
  el.width = 1800
  el.height = 2250
  const g = el.getContext('2d')!
  g.scale(2, 2)
  g.fillStyle = world.sheet
  g.fillRect(0, 0, size, 1125)
  const both = leg === 1
  const { cal, length } = replay.track
  const player = cup[slot]
  const automated = player.some((run) => run.demo)
  const total = both ? player[0].ms + player[1].ms : replay.result.finish
  const photo = both ? 566 : 693
  photograph(g, world, replay, photo)
  function text(
    s: string,
    x: number,
    y: number,
    px: number,
    weight: number,
    align: CanvasTextAlign = 'center',
    max = 796,
    col = ink,
  ) {
    const setFont = (size: number) => {
      g.font = weight + ' ' + size + 'px "Instrument Sans", sans-serif'
      g.letterSpacing = (size > 75 ? -0.034 : -0.017) * size + 'px'
    }
    setFont(px)
    const width = g.measureText(s).width
    if (width > max) setFont((px * max) / width)
    g.fillStyle = col
    g.textAlign = align
    g.textBaseline = 'middle'
    g.fillText(s, x, y, max)
  }
  const name = circuitName(cal.data)
  const named = cal.data.origin === 'github'
  const badge = driver
    ? 'Driven by @' + driver
    : automated
      ? 'Computer replay'
      : both
        ? 'Home & Away'
        : named
          ? meter(length)
          : name
  if (driver && driver.length > 19) {
    text('Driven by', size - 50, 48, 22, 460, 'right', 540, 'white')
    text('@' + driver, size - 50, 82, 31, 560, 'right', 540, 'white')
  } else text(badge, size - 50, 65, 32, 560, 'right', 540, 'white')
  const stats =
    meter(length) +
    '  ·  ' +
    cal.total.toLocaleString('en-US') +
    (cal.total === 1 ? ' contribution' : ' contributions')
  const gridY = 963
  if (named && !both) {
    text(time(total), size / 2, photo + 111, 164, 565)
    text(name, size / 2, gridY - 42, 38, 545, 'center', 790, '#304139')
  } else {
    if (named) text('Combined time', size / 2, photo + 68, 40, 545)
    else text(both ? 'Combined time' : stats, size / 2, photo + 68, 30, 475, 'center', 800, '#46534d')
    text(time(total), size / 2, photo + 185, 164, 565)
  }
  if (both) {
    const first = new Replay(course(cup.tracks[0]), player[0])
    ;[first, replay].forEach((r, i) => {
      const y = 861 + i * 117
      text(circuitName(cup.tracks[i]), 52, y, 23, 520, 'left', 625)
      text(time(player[i].ms), size - 52, y, 23, 520, 'right', 144)
      g.save()
      g.translate(0, y + 23)
      g.scale(1, 0.67)
      drawTrack(g, r, 0, 15, world.sheet)
      g.restore()
    })
  } else drawTrack(g, replay, gridY, 15, world.sheet)
  return el
}
