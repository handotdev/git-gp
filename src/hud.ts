import { blueCar, redCar, colorFor } from './livery.ts'
import { circuitName, trackLabel, TODAYS_RECORD } from './labels.ts'
import { gear } from './sound.ts'
import { GO } from './grid.ts'
import { wordmark } from './identity.ts'
import { Vector3 } from 'three'
import { palette, clamp, smooth, ease, mix, weekDays } from './calendar.ts'
import { BLOCK, offset, U, type Course, type Knot } from './course.ts'
import {
  time,
  gap,
  HZ,
  brakeMargin,
  GRID_BACK,
  REVERSE_SPEED,
  inReverse,
  BOOST_CHARGE,
  BOOST_DURATION,
  type Car,
} from './drive.ts'
import type { MirrorBox } from './mirror.ts'
import type { Practice } from './practice.ts'
import { msAt, type Replay } from './replay.ts'
import type { World } from './world.ts'
import type { Ghost } from './car.ts'
export const red = '#f33919',
  ink = '#092922',
  paper = '#f6f3e8',
  acid = '#d2ff47'
const mono = '"IBM Plex Mono", monospace',
  cond = 'Anton,Impact,sans-serif',
  sans = '"Instrument Sans",sans-serif'
const light = '#fffef3',
  dim = '#69756b',
  navy = 'rgba(4,24,24,.87)',
  blue = '#8cecfe'
const fmt = (v: number) => v.toLocaleString('en-US')
export const source = (t: Course) =>
  t.cal.data.origin === 'demo' ? 'Built-in' : t.cal.data.origin === 'import' ? 'Import' : 'GitHub'
export function meter(v: number) {
  return (v / 1000).toFixed(2) + ' km'
}
export function fitLabel(s: string, n: number) {
  return s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…'
}
type View = 'home' | 'ready' | 'race' | 'podium' | 'watch' | 'map'
export type Status = {
  origin?: DOMRect
  mirror?: MirrorBox
  practice?: Practice
  view: View
  intro: number
  outro: number
  car: Car
  elapsed: number
  ghost?: Ghost
  gap?: number
  ghostName?: string
  recordTime?: number
  live?: boolean
  friend?: {
    seat: 0 | 1
    lead: number
    gapMs?: number
    hidden: boolean
    warning: string
    waiting: boolean
    cover: number
  }
  badge?: string
  history?: Replay
  reduced: boolean
  touch: boolean
  hover: number
  autogas: boolean
  capture?: boolean
  loop?: boolean
  seekable?: boolean
  gamepad?: boolean
  pressed?: (key: string) => boolean
}
function rounded(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  col: string,
) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  g.fillStyle = col
  g.fill()
}
export class Hud {
  ctx: CanvasRenderingContext2D
  world: World
  W = 0
  H = 0
  mapBox = [0, 0, 0, 0]
  turnBox: number[] | undefined
  constructor(canvas: HTMLCanvasElement, world: World) {
    this.ctx = canvas.getContext('2d')!
    this.world = world
  }
  resize(w: number, h: number, scale: number) {
    const g = this.ctx
    this.W = w
    this.H = h
    g.canvas.width = Math.round(w * scale)
    g.canvas.height = Math.round(h * scale)
    g.setTransform(scale, 0, 0, scale, 0, 0)
  }
  get geometry() {
    const w = this.world.gridSize(),
      u = w / 53
    return { w, u, x: (this.W - w) / 2, y: this.world.compact ? this.H / 2 : (this.H - u * 7) / 2 }
  }
  hit(x: number, y: number) {
    const rect = this.geometry
    y -= this.ctx.canvas.getBoundingClientRect().top
    const u = (x - rect.x) / rect.u,
      v = (y - rect.y) / rect.u
    if (u < 0 || v < 0 || v >= 7 || u >= 53) return -1
    return Math.floor(u) * 7 + Math.floor(v) - this.world.track.cal.pad
  }
  text(
    s: string,
    x: number,
    y: number,
    size: number,
    col = ink,
    align: CanvasTextAlign = 'left',
    font = mono,
    weight = 500,
    max = 5000,
  ) {
    const g = this.ctx
    g.fillStyle = col
    g.textAlign = align
    g.textBaseline = 'middle'
    g.font = weight + ' ' + size + 'px ' + font
    g.fillText(s, x, y, max)
  }
  rule(x: number, y: number, b: number, a: number, col: string, w = 1) {
    const g = this.ctx
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(b, a)
    g.strokeStyle = col
    g.lineWidth = w
    g.stroke()
  }
  grid(st: Status) {
    const g = this.ctx,
      t = this.world.track,
      { w, u, x, y } = this.geometry,
      H = this.H,
      W = this.W
    const cal = t.cal,
      small = W < 640,
      tiny = H < 520
    const fs = clamp(W / 112, 10, 14),
      sm = Math.max(10, fs - 1)
    const home = st.view === 'home',
      bottom = y + u * 7,
      playing = st.view === 'race' || st.view === 'watch'
    const n = cal.months.length,
      move = st.intro > 1.47 && !st.outro && playing
    const key = small ? 10 : fs
    if (move) g.globalAlpha *= smooth(1.69, 1.48, st.intro)
    if (!home) {
      const y1 = y - (tiny ? 34 : small ? 46 : 53)
      const demo = cal.data.origin === 'demo'
      const who = demo && st.capture ? trackLabel(cal.data) : circuitName(cal.data)
      const githubIntro = cal.data.origin === 'github' && playing && !st.outro && !st.capture
      const label = demo || githubIntro ? '' : source(t).toUpperCase()
      const sw = label ? label.length * (key * 0.613) + 25 : 0
      if (label) {
        rounded(g, x, y1 - 10, sw - 9, 20, 3, ink)
        this.text(label, x + (sw - 9) / 2, y1 + 0.55, key, paper, 'center')
      }
      const total = fmt(cal.total) + (cal.total === 1 ? ' contribution' : ' contributions')
      const ttl = w * (tiny ? 0.298 : small ? 0.473 : 0.4)
      const handleRoom = Math.max(1, tiny ? w * 0.34 - sw - 2 : Math.min(w * 0.49, w - ttl - sw - 10))
      this.text(
        fitLabel(who, Math.floor((handleRoom / (key + 2)) * 1.69)),
        x + sw,
        y1 + 0.5,
        key + 2,
        ink,
        'left',
        sans,
        720,
        handleRoom,
      )
      this.text(total, x + w, y1 + 0.5, key + 2, ink, 'right', sans, 640, ttl)
      if (tiny) this.text(cal.range, W * 0.5, y1 + 0.5, sm, dim, 'center', mono, 500, w * 0.316)
    }
    let prev = -90
    cal.months.forEach((d, i) => {
      if (!i && n > 12 && cal.months[1].w * u < fs * 2.8) return
      const lx = x + (d.w + 0.06) * u
      if (lx - prev < (small ? 18 : fs * 2.44)) return
      this.text(
        d.month.toUpperCase(),
        lx,
        y - (tiny ? 10 : small ? 14 : 17),
        sm,
        dim,
        'left',
        mono,
        500,
        small ? u * 3.66 : 90,
      )
      prev = lx
    })
    if (!small)
      for (const r of [1, 3, 5])
        this.text(weekDays[r].slice(0, W < 960 ? 1 : 3), x - 13, y + u * (r + 0.5), sm, dim, 'right')
    if (!tiny) {
      this.text(
        cal.range,
        x,
        bottom + (small ? 19 : 24),
        sm,
        dim,
        'left',
        mono,
        500,
        w * (small ? 0.72 : 0.54),
      )
      const side = small ? 9 : clamp(u * 0.63, 10, 15)
      if (st.seekable && W > 854) this.text('PICK A DAY TO REPLAY', W * 0.5, bottom + 24, sm, ink, 'center')
      if (!small) this.text('Less', x + w - 5 * (side + 3) - 59, bottom + 24, sm, dim, 'right')
      if (!small) this.text('More', x + w, bottom + 24, sm, dim, 'right')
      palette.forEach((color, i) =>
        rounded(
          g,
          x + w - (5 - i) * (side + 3) - (small ? 0 : 47),
          bottom + (small ? 19 : 24) - side / 2,
          side,
          side,
          2,
          color,
        ),
      )
    }
    if (!playing) this.hoverDay(st)
  }
  hoverDay(st: Status) {
    const t = this.world.track
    const d = t.cal.days[st.hover]
    if (d) {
      const { x, y, u } = this.geometry,
        { ctx: g, W } = this
      const ax = x + (d.w + 0.5) * u,
        ay = y + (d.r + 0.5) * u
      const stamp = st.seekable && st.history ? '  /  ' + time(st.history.timeAt(t.dayS(d.id))) : ''
      const line = d.label + ' · ' + fmt(d.n) + (d.n === 1 ? ' contribution' : ' contributions') + stamp
      g.strokeStyle = red
      g.lineWidth = 2
      g.beginPath()
      g.roundRect(ax - u * 0.5, ay - u * 0.5, u, u, u * 0.16)
      g.stroke()
      const width = Math.min(W - 10, line.length * 7.4 + 26),
        xx = clamp(ax, 5 + width / 2, W - 5 - width / 2)
      // Keep the track caption clear while inspecting the first few rows.
      const compact = this.world.compact
      const height = compact ? clamp(u * 3, 23, 31) : 31
      let top = ay - u * 0.52 - height - (compact ? 5 : 8)
      if (compact && top < y - 3) top = d.r < 4 ? ay + u * 0.52 + 5 : y - 3
      rounded(g, xx - width / 2, top, width, height, 4, ink)
      this.text(line, xx, top + (height + 1) / 2, 12, paper, 'center', mono, 500, width - 12)
    }
  }
  line(st: Status) {
    const { ctx: g, world: world } = this,
      { W, H } = this,
      t = world.track
    const proj = new Vector3(),
      out = st.outro
    const trail = out || st.view === 'podium' ? 1 : ease(0.07, 1.5, st.intro)
    if (!trail) return
    g.save()
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.globalAlpha *= out ? smooth(1.34, 2.31, out) : smooth(2.89, 2.24, st.intro)
    const width = world.compact
      ? mix(clamp(W / 442, 1.75, 4), clamp(world.gridSize() / 296, 1.5, 2.2), smooth(2.42, 3.28, out))
      : clamp(W / 442, 1.75, 4)
    let tx = -10,
      ty = -10
    g.beginPath()
    const mark = (p: { x: number; y: number; z: number }) => {
      proj.copy(p).project(world.camera)
      tx = ((proj.x + 1) * W) / 2
      ty = ((1 - proj.y) * H) / 2
      g.lineTo(tx, ty)
    }
    if (out && st.history) {
      const frames = st.history.samples
      for (let i = 0; i < frames.length; i += 6) {
        const c = frames[i]
        mark(offset(t.at(c.s), c.u))
      }
      mark(t.at(t.length))
    } else {
      for (let i = 0; i < t.knots.length; i += 4) {
        const p = t.knots[i]
        if (p.s > t.length * trail) break
        mark(p)
      }
    }
    g.strokeStyle = world.sheet
    g.lineWidth = width + 2
    g.stroke()
    g.strokeStyle = red
    g.lineWidth = width
    g.stroke()
    g.fillStyle = red
    g.strokeStyle = light
    g.lineWidth = 1.5
    g.beginPath()
    g.arc(tx, ty, width * 1.58, 0, 2 * Math.PI)
    g.fill()
    g.stroke()
    g.restore()
  }
  mini(st: Status, c: Car, t: Course, x: number, y: number, w: number, h: number, compact = false) {
    const g = this.ctx,
      u = w / 53,
      v = h / 7
    const day = t.dayAt(c.s)
    const show = (s: string, x1: number, y1: number, align: CanvasTextAlign = 'left', col = light) =>
      this.text(s, x1, y1, compact ? 10 : 12, col, align, mono, 500, w * 0.6)
    const m = compact ? 9 : 13
    rounded(g, x - m, y - m - 22, w + 2 * m, h + 2 * m + 22, 6, navy)
    this.mapBox = [x - m, y - m - 22, w + 2 * m, h + 2 * m + 22]
    show(day.label.toUpperCase(), x, y - 14)
    show(
      day.n ? fmt(day.n) + (day.n === 1 ? ' CONTRIBUTION' : ' CONTRIBUTIONS') : 'OPEN WATER',
      x + w,
      y - 14,
      'right',
      day.n ? acid : blue,
    )
    const guide = ['#25505a', '#6eaa68', '#439c5a', '#30894a', '#227754']
    for (const d of t.cal.days) {
      g.fillStyle = guide[d.level]
      g.fillRect(x + u * d.w, y + v * d.r, Math.max(1, u - 0.9), Math.max(1, v - 0.93))
    }
    const px = (p: Knot) => x + u * (U(p.x) + 0.5)
    const py = (p: Knot) => y + v * (p.z / BLOCK + 3.5)
    const point = (s: number) => t.at(clamp(s, 0, t.length))
    const me = point(c.s)
    const other = st.ghost && point(st.ghost.s)
    // Trace the course once, including both exact positions between sampled
    // knots. The progress colour changes at the local car, even on a bend.
    let i = 0
    const traceTo = (end: Knot) => {
      while (i < t.knots.length && t.knots[i].s < end.s) {
        const p = t.knots[i]
        g.lineTo(px(p), py(p))
        i += 15
      }
      g.lineTo(px(end), py(end))
    }
    g.beginPath()
    if (other && other.s < me.s) traceTo(other)
    traceTo(me)
    g.strokeStyle = st.friend?.seat ? '#508fff' : '#ff5834'
    g.lineWidth = 2.54
    g.stroke()
    g.beginPath()
    g.moveTo(px(me), py(me))
    if (other && other.s > me.s) traceTo(other)
    traceTo(t.knots[t.knots.length - 1])
    g.strokeStyle = light
    g.lineWidth = 1.55
    g.stroke()
    const dot = (p: Knot, col: string, r: number, angle = 0, cut = 0) => {
      g.beginPath()
      g.arc(px(p), py(p), r, angle + cut, angle + Math.PI * 2 - cut)
      if (cut) g.closePath()
      g.fillStyle = col
      g.fill()
      g.strokeStyle = light
      g.lineWidth = 1.5
      g.stroke()
    }
    const radius = 4.7
    if (st.friend && other) {
      const [r, b] = st.friend.seat ? [other, me] : [me, other]
      const dx = px(b) - px(r),
        dy = py(b) - py(r)
      const gap = Math.hypot(dx, dy)
      // Split the overlap through the midpoint. Within two pixels turn
      // the divider towards horizontal so Red stays on top at a tie.
      const angle = Math.atan2(dy + Math.max(0, 2 - gap), dx)
      const separation = dx * Math.cos(angle) + dy * Math.sin(angle)
      const cut = Math.acos(clamp(separation / (2 * radius), -1, 1))
      g.save()
      g.lineJoin = 'round'
      dot(b, blueCar, radius, angle + Math.PI, cut)
      dot(r, redCar, radius, angle, cut)
      g.restore()
    } else if (st.friend) {
      dot(me, st.friend.seat ? blueCar : redCar, radius)
    } else {
      if (other) dot(other, blue, 3.5)
      dot(me, red, 4.3)
    }
  }
  timing(st: Status) {
    const g = this.ctx,
      t = this.world.track,
      c = st.car,
      W = this.W,
      H = this.H
    const small = W < 690,
      short = H < 530,
      portrait = W / H <= 1.1
    const m = clamp(W * 0.028, 14, 50),
      ui = clamp(Math.min(W / 1280, H / 810), 0.75, 1.45)
    const tsize = st.friend && W < 360 ? 26 : clamp(41 * ui, small ? 26 : 34, 58)
    const xx = m + 11,
      yy = m + tsize * 0.59
    const duel = st.friend
    const timeLabel = duel
      ? duel.waiting
        ? 'FINISHED'
        : duel.lead === 0
          ? 'SIDE BY SIDE'
          : duel.lead > 0
            ? 'P1'
            : 'P2'
      : st.view === 'watch'
        ? st.ghostName === 'CPU'
          ? 'CPU  /  REPLAY'
          : 'REPLAY'
        : st.live
          ? 'LIVE  ·  ' + (st.badge || 'DUEL')
          : st.badge || 'TIME TRIAL'
    g.save()
    let grad = g.createLinearGradient(0, 0, 0, H)
    grad.addColorStop(0, '#0015149c')
    grad.addColorStop(0.25, '#00161404')
    grad.addColorStop(0.53, '#07171100')
    grad.addColorStop(1, '#010e1289')
    g.fillStyle = grad
    g.fillRect(0, 0, W, H)
    rounded(g, m - 4, m - 6, tsize * 3.96 + 20, tsize * 1.5 + 11, 5, 'rgba(5,23,23,.59)')
    rounded(g, m, m, 4, tsize * 1.5, 1, st.view === 'watch' ? blue : duel?.seat ? blueCar : red)
    g.shadowColor = '#0217177a'
    g.shadowBlur = 7
    this.text(time(st.practice?.elapsed ?? msAt(c)), xx, yy, tsize, light, 'left', cond, 400)
    if (st.practice) rounded(g, m, m + tsize * 1.5 + 1, tsize * 3.96 * st.practice.progress, 3, 1, acid)
    g.shadowBlur = 0
    const named = st.ghostName?.startsWith('@')
    const detail = st.capture
      ? fitLabel(trackLabel(t.cal.data).toUpperCase(), 22)
      : st.recordTime && st.gap !== undefined
        ? TODAYS_RECORD.toUpperCase() + '  ' + time(st.recordTime)
        : timeLabel
    const row = yy + tsize * 0.75,
      labelSize = small ? 10 : 12,
      labelWidth = tsize * 3.96 - 5
    this.text(detail, xx, row, labelSize, light, 'left', mono, 500, labelWidth)
    if (duel && !duel.waiting && duel.lead !== 0 && !st.capture) {
      const distance = Math.abs(duel.lead)
      const metres = distance.toFixed(distance < 10 ? 1 : 0) + 'm'
      this.text(metres, xx + labelWidth, row, labelSize, light, 'right', mono, 500)
      if (duel.gapMs !== undefined) {
        const color = duel.gapMs < 0 ? acid : '#ffb399'
        const size = Math.min(labelSize * 1.3, tsize * 0.39)
        // Leave room for five fixed-width characters on the right so a
        // change in the metre count never moves or rescales the split.
        this.text(
          gap(duel.gapMs) + 's',
          xx + labelSize * 2,
          row,
          size,
          color,
          'left',
          mono,
          600,
          labelWidth - labelSize * 5.5,
        )
      }
    }
    if (st.gap !== undefined) {
      const delta = st.gap,
        txt = gap(delta),
        w = named
          ? Math.min(
              W * 0.49,
              Math.max(tsize * 3.96 + 12, st.ghostName!.length * (small ? 6 : 7) + (small ? 77 : 103)),
            )
          : small
            ? 102
            : 156
      rounded(g, m, m + tsize * 1.5 + 9, w, small ? 24 : 31, 4, navy)
      this.text(
        named
          ? fitLabel(st.ghostName!, Math.floor((w - (small ? 72 : 98)) / (small ? 6 : 7)))
          : (st.ghostName || 'GHOST').toUpperCase(),
        m + 9,
        m + tsize * 1.5 + (small ? 21 : 24.5),
        named && small ? 10 : small ? 9 : 11,
        blue,
        'left',
        mono,
        500,
        named ? w - (small ? 72 : 98) : w * 0.37,
      )
      this.text(
        txt,
        m + w - 9,
        m + tsize * 1.5 + (small ? 21 : 24.5),
        small ? 12 : 16,
        delta <= 0 ? acid : '#ffb399',
        'right',
        mono,
        600,
        w * 0.5,
      )
    }
    const end = st.practice?.exit ?? t.length
    const corner = t.turns.find((a) => a.s > c.s - 18 && a.s < end),
      left = end - c.s
    this.turnBox = undefined
    if (st.mirror) {
      const { x, y, w, h } = st.mirror
      g.save()
      g.clearRect(x, y, w, h)
      g.strokeStyle = '#081716'
      g.lineWidth = 6
      g.shadowBlur = 7
      g.shadowColor = '#01171888'
      g.beginPath()
      g.roundRect(x, y, w, h, 6)
      g.stroke()
      g.shadowBlur = 0
      g.lineWidth = 1
      g.strokeStyle = '#f6fff86b'
      g.stroke()
      g.restore()
    } else if (left > 5) {
      const finish = (left < 240 || !!st.practice) && !corner
      const d = corner ? corner.s - c.s : left
      const straight = d > 330 && !finish
      // Give the driver a little less than half a second to respond.
      // The arrow stays put, even as the sign switches to a target speed.
      const braking =
        st.view === 'race' &&
        !st.capture &&
        t.cal.data.generator !== 1 &&
        corner &&
        d > 4 &&
        c.v > corner.speed + 1.8 &&
        brakeMargin(c, corner, 0.46) > 0
      const watchTight = st.view === 'watch' && W < 390
      const scale = portrait ? (watchTight || (duel && W < 360) ? 0.73 : 0.78) : ui
      const sx = portrait ? Math.max(174 + 22 * scale, W * 0.592) : W * 0.5,
        sy = m + ui * 19
      this.turnBox = [sx - 68 * scale, sy - 19 * scale, 136 * scale, 49 * scale]
      g.save()
      g.translate(sx, sy)
      g.scale(scale, scale)
      rounded(g, -68, -19, 136, 49, 5, braking ? '#c43213' : navy)
      const dir = corner?.k && corner.k < 0 ? -1 : 1
      const col = braking
        ? light
        : finish || straight
          ? acid
          : Math.abs(corner?.k ?? 0) > 0.008
            ? '#ff9d64'
            : acid
      g.save()
      g.translate(-43, 6)
      g.scale(dir, 1)
      g.lineWidth = 3.5
      g.lineJoin = 'round'
      g.lineCap = 'round'
      g.strokeStyle = col
      if (!finish) {
        g.beginPath()
        if (straight || !corner) {
          g.moveTo(0, 11)
          g.lineTo(0, -10)
          g.moveTo(-8, -3)
          g.lineTo(0, -11)
          g.lineTo(8, -3)
        } else {
          g.moveTo(-8, 11)
          g.lineTo(-8, -1)
          g.quadraticCurveTo(-8, -8, 0, -8)
          g.lineTo(11, -8)
          g.moveTo(4, -15)
          g.lineTo(11, -8)
          g.lineTo(4, -1)
        }
        g.stroke()
      } else {
        g.fillStyle = col
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++) if ((i + j) % 2 === 0) g.fillRect(i * 6 - 12, j * 6 - 12, 6, 6)
      }
      g.restore()
      this.text(
        braking
          ? 'BRAKE'
          : finish
            ? st.practice
              ? 'SPLIT'
              : 'FINISH'
            : straight
              ? 'STRAIGHT'
              : corner
                ? 'TURN ' + String(corner.id).padStart(2, '0')
                : 'FINISH',
        -19,
        -5,
        11,
        light,
      )
      this.text(
        braking && corner
          ? Math.round((corner.speed * 3.6) / 5) * 5 + ' KM/H'
          : d > 999
            ? (d / 1000).toFixed(1) + ' KM'
            : d > 15
              ? Math.round(d / 5) * 5 + ' M'
              : 'NOW',
        -20,
        14,
        16,
        col,
        'left',
        mono,
        600,
      )
      g.restore()
    }
    const watching = st.view === 'watch' && !st.capture
    const touch = st.touch && !st.capture && !watching
    const compactWatch = watching && (W <= 780 || short)
    if (portrait) {
      const w = Math.min(W - 48, 272)
      const clear = m + tsize * 1.5 + (st.gap !== undefined ? (small ? 70 : 78) : 43)
      const toolbar = st.view === 'watch' && W <= 400 ? 134 : 0
      this.mini(
        st,
        c,
        t,
        (W - w) * 0.5,
        Math.max(clear, toolbar, Math.min(152, H * 0.191)),
        w,
        w / 8.2,
        true,
      )
    } else if (duel) {
      // A passing car fills the bottom corner in chase view. Group
      // route and timing in the sky so neither can hide a rear wheel.
      const width = Math.min(276, W * 0.265)
      this.mini(st, c, t, m + 5, m + tsize * 1.5 + 44, width, width / 8.2, true)
    } else if ((touch && short) || compactWatch) {
      const width = Math.min(227, W * 0.292)
      this.mini(
        st,
        c,
        t,
        m + 6,
        m + tsize * 1.5 + (st.gap !== undefined ? 78 : 51),
        width,
        width / 8.2,
        true,
      )
    } else {
      const width = Math.min(W * (short ? 0.32 : 0.241), 330)
      this.mini(st, c, t, m + 13, H - m - width / 7.92 - 12 - (touch ? 108 : 0), width, width / 7.92, short)
    }
    const x2 = portrait && !watching ? W / 2 : W - m,
      y2 =
        H -
        m -
        (touch ? (portrait ? 14 : short ? 105 : 123) : watching && (portrait || compactWatch) ? 60 : 5)
    const reversing = inReverse(c)
    const kmh = Math.round(Math.abs(c.v) * 3.6)
    const gnum = reversing ? 'R' : gear(c.v)
    const center = portrait && !watching
    const scale =
      watching && portrait
        ? 0.48
        : compactWatch
          ? 0.62
          : portrait
            ? touch
              ? clamp(W / 790, 0.39, 0.72)
              : 0.8
            : touch && short
              ? 0.63
              : ui
    g.save()
    g.translate(x2, y2)
    g.scale(scale, scale)
    if (center) g.translate(85, 0)
    const ready = c.charge >= BOOST_CHARGE
    const charging = c.charge > 0 && !ready
    const lime = ready || (c.boost > 0 && !charging)
    const accent = c.hit > 0 ? '#ff6543' : reversing || lime ? acid : light
    g.save()
    g.transform(1, 0, -0.115, 1, 0, 0)
    this.text(String(kmh).padStart(3, '0'), -54, -48, 71, light, 'right', cond, 400)
    g.restore()
    this.text('KM/H', -1, -31, 15, light, 'right')
    rounded(g, -35, -82, 35, 38, 3, accent)
    this.text(String(gnum), -17, -60, 26, ink, 'center', cond, 400)
    const fill = reversing
      ? clamp(-c.v / REVERSE_SPEED)
      : c.charge
        ? clamp(c.charge / BOOST_CHARGE)
        : c.boost
          ? clamp(c.boost / BOOST_DURATION)
          : clamp(c.v / 81)
    const bars = charging ? Math.min(19, fill * 20) : fill * 20
    for (let i = 0; i < 20; i++) {
      g.fillStyle = i < bars ? (lime ? acid : charging || i < 16 ? light : red) : '#f4ffe740'
      g.fillRect(-174 + 8.71 * i, -9, 6.5, 5.5)
    }
    const room = Math.ceil(c.s - GRID_BACK)
    const compactDrift = touch && scale < 0.75 && (charging || lime)
    let hint = ''
    if (c.hit) hint = 'RAIL CONTACT'
    else if (room <= 0) hint = 'END OF GRID'
    else if (reversing) hint = room <= 15 ? 'GRID END  ' + room + ' M' : 'REVERSE'
    else if (ready) hint = compactDrift ? 'RELEASE' : 'RELEASE FOR BOOST'
    else if (charging) hint = 'DRIFT'
    else if (c.boost) hint = compactDrift ? 'BOOST' : 'EXIT BOOST'
    if (hint) {
      const height = compactDrift ? 37 : 27
      rounded(g, -174, -96 - height, 172, height, 4, c.hit ? red : charging ? light : acid)
      this.text(
        hint,
        -88,
        -96 - height / 2,
        compactDrift ? 23 : 13,
        c.hit ? light : ink,
        'center',
        mono,
        650,
      )
    }
    g.restore()
    // A very early streak or peak can sit right under the launch cue.
    // The car only travels a few metres before the cue has faded.
    if (
      !short &&
      !st.practice?.countdown &&
      (!portrait || (c.ticks >= 85 && c.dist > 0 && !duel?.warning && !duel?.waiting))
    )
      this.landmark(st, c, t, portrait || !!duel)
    g.restore()
  }
  landmark(st: Status, c: Car, t: Course, below: boolean) {
    const g = this.ctx,
      cal = t.cal
    const range = (i: number, n: number) =>
      (cal.days[i].label + ' – ' + cal.days[i + n - 1].label).toUpperCase()
    const streak = cal.streak
    const events = [
      ...t.crossings.map((b) => ({
        s: b.s,
        name: b.length + ' DAYS OFF',
        info: range(b.first, b.length) + '   /   ' + Math.round(b.end - b.s) + ' M BRIDGE',
        color: blue,
      })),
      ...(streak?.length >= 3
        ? [
            {
              s: t.dayS(streak.start),
              name: streak.length + '-DAY STREAK',
              info: range(streak.start, streak.length) + '   /   ' + streak.length + ' ARCHES',
              color: acid,
            },
          ]
        : []),
      ...(cal.peak >= 0
        ? [
            {
              s: t.dayS(cal.peak),
              name: fmt(cal.max) + (cal.max === 1 ? ' CONTRIBUTION' : ' CONTRIBUTIONS'),
              info: cal.days[cal.peak].label.toUpperCase() + '   /   BUSIEST DAY',
              color: acid,
            },
          ]
        : []),
    ]
    const feature = events
      .filter((e) => c.s > e.s - 69 && c.s < e.s + 125)
      .sort((a, b) => Math.abs(c.s - a.s) - Math.abs(c.s - b.s))[0]
    if (!feature) return
    const delta = c.s - feature.s,
      k = smooth(-69, -46, delta) * smooth(125, 96, delta)
    const [x, y, w, h] = this.mapBox
    const compact = below || w < 260
    const height = compact ? 46 : 54,
      sub = compact ? 10 : 11
    const y0 = below ? y + h + 4 : y - height - 5
    const top = y0 + (st.reduced ? 0 : (1 - k) * (below ? -7 : 7))
    g.save()
    g.globalAlpha *= k
    rounded(g, x, top, w, height, 5, navy)
    rounded(g, x + 8, top + 7, 3, height - 14, 1, feature.color)
    this.text(
      feature.name,
      x + 20,
      top + height * 0.34,
      compact ? 17 : 21,
      feature.color,
      'left',
      cond,
      400,
      w - 30,
    )
    this.text(feature.info, x + 20, top + height * 0.755, sub, light, 'left', mono, 500, w - 30)
    g.restore()
  }
  private bindings(st: Status) {
    const { ctx: g, W, H } = this
    const sets: [string[], string][] = st.gamepad
      ? [
          [['RT'], 'Throttle'],
          [['LT'], 'Brake'],
          [['A'], 'Drift'],
        ]
      : [
          [st.autogas ? [] : ['W'], st.autogas ? 'Auto gas' : 'Throttle'],
          [['A', 'D'], 'Steer'],
          [['S'], 'Brake'],
          [['Shift'], 'Drift'],
        ]
    const small = W < 560
    const key = (s: string) => (s === 'Shift' ? 53 : s.length === 1 ? 29 : 34)
    const size = small ? 14 : 15
    const pad = small ? 11 : 18
    const space = small ? 13 : 26
    const gap = small ? 6 : 10
    g.save()
    g.font = '540 ' + size + 'px ' + sans
    const widths = sets.map(
      ([keys, action]) =>
        Math.ceil(g.measureText(action).width) +
        keys.reduce((s, k) => s + key(k) + 4, 0) +
        (keys.length ? gap - 4 : 0),
    )
    const w = widths.reduce((a, b) => a + b) + (sets.length - 1) * space + 2 * pad
    const scale = Math.min((W - 20) / w, clamp(H / 750, 0.81, 1.15))
    g.translate(Math.round((W - w * scale) / 2), Math.round(clamp(H * 0.025, 9, 30)))
    g.scale(scale, scale)
    rounded(g, 0, 0, w, 53, 12, 'rgba(9,20,18,.91)')
    let left = pad
    for (const [i, [keys, action]] of sets.entries()) {
      let x = left
      for (const k of keys) {
        const pressed = st.pressed?.(k)
        const width = key(k)
        const y = pressed ? 14 : 11
        rounded(g, x, 14, width, 28, 6, pressed ? '#90b83d' : '#a6afa9')
        rounded(g, x, y, width, 28, 6, pressed ? acid : '#fcfcf9')
        this.text(k, x + width / 2, y + 14.5, k.length > 1 ? 14 : 16, '#101b17', 'center', sans, 665)
        x += width + 4
      }
      this.text(action, left + widths[i], 26.5, size, '#fcfcf9', 'right', sans, 540)
      left += widths[i] + space
    }
    g.restore()
  }
  draw(st: Status) {
    const { ctx: g, world, W, H } = this,
      t = world.track,
      c = st.car
    g.clearRect(0, 0, W, H)
    g.save()
    const race = st.view === 'race' || st.view === 'watch'
    const intro = st.intro,
      out = st.outro
    const cover = race && !out && intro < 0.46 ? st.origin : undefined
    // Fade the grid and labels onto the page. A translucent wash over
    // the whole frame also tints the empty space during compositing.
    const surface = world.renderer.domElement
    if (cover || surface.style.opacity) {
      const reveal = cover ? smooth(0.06, 0.32, intro) : 1
      surface.style.opacity = reveal < 1 ? String(reveal) : ''
      g.globalAlpha = reveal
    }
    const top = H * 0.223,
      sm = W < 650
    const sz = Math.min(sm ? W * 0.124 : W * 0.075, H * 0.116)
    if (st.view === 'podium') {
      this.line(st)
      if (world.compact) this.hoverDay(st)
    }
    if (!world.compact && (!race || intro < 1.73 || out > 2.88)) {
      g.save()
      if (out) g.globalAlpha *= smooth(2.88, 3.28, out)
      this.grid(st)
      if (race) {
        const yes = out > 0 && !st.loop
        if (yes) this.text(time(c.finish), W / 2, top, sz, ink, 'center', cond, 400, W * 0.82)
        else if (!cover) wordmark(g, W * 0.5, top, sz * 1.14, ink, red, true)
        const km = meter(t.length).toUpperCase()
        const year = t.cal.data.origin === 'import' ? '365 DAYS' : '365 DAYS ON GITHUB'
        if (st.recordTime && st.badge && !yes) {
          this.text(st.badge, W * 0.5, H * 0.807, sm ? 11 : 14, ink, 'center', mono, 600, W * 0.89)
        }
        const note = yes
          ? 'FINISH   /   ' + km
          : st.loop
            ? year + '   →   ' + km
            : km + '    /    ' + t.cal.active + (t.cal.active === 1 ? ' TOWER' : ' TOWERS')
        this.text(
          note,
          W * 0.5,
          H * 0.74,
          st.loop ? (sm ? 15 : 21) : sm ? 12 : 16,
          ink,
          'center',
          mono,
          500,
          W * 0.93,
        )
      }
      g.restore()
    }
    // Hide racing telemetry only. Keep grid ID, connection and finish
    // notices, and leave the touch pedals and rear camera operational.
    const hidden = st.friend?.hidden && intro >= GO
    if (race && !hidden) this.line(st)
    // Reuse the same letterforms and match the first frame to the
    // measured SVG. This runs inside the normal calendar reveal.
    if (cover) {
      const k = 1 - Math.pow(1 - clamp(intro / 0.46), 3)
      g.globalAlpha = 1
      wordmark(
        g,
        mix(cover.x + cover.width / 2, W * 0.5, k),
        mix(cover.y + cover.height / 2, top, k),
        mix(cover.width / 3.06, sz * 1.14, k),
        ink,
        red,
        true,
      )
    }
    if (hidden) this.turnBox = undefined
    else if (race && intro >= GO && out < 0.45) {
      g.globalAlpha = smooth(0.45, 0.15, out)
      this.timing(st)
      const portrait = W / H <= 1.1
      const mapBottom = this.mapBox[1] + this.mapBox[3]
      if (st.practice?.countdown) {
        const p = st.practice,
          secs = p.countdown / HZ
        const y = portrait ? Math.max(H * 0.36, mapBottom + 50) : H * 0.34
        const w = Math.min(W - 32, 304)
        rounded(g, W / 2 - w / 2, y - 36, w, 72, 7, navy)
        this.text(String(Math.ceil(secs)), W / 2 - w / 2 + 31, y - 1, 46, acid, 'center', cond, 400)
        this.text(p.label.toUpperCase(), W / 2 - w / 2 + 60, y - 13, 12, light, 'left', mono, 500, w - 72)
        const throttle = st.gamepad ? 'RT' : st.touch || st.autogas ? 'AUTO' : 'HOLD W'
        this.text(
          throttle + '  /  BEAT ' + time(p.goal),
          W / 2 - w / 2 + 60,
          y + 11,
          13,
          acid,
          'left',
          mono,
          500,
          w - 72,
        )
        rounded(g, W / 2 - w / 2, y + 33, (w * secs) / (p.attempts === 1 ? 2 : 1), 3, 1, acid)
      } else if (c.ticks < 85 && (c.v > 1 || st.view === 'race')) {
        g.globalAlpha *= smooth(85, 38, c.ticks)
        g.shadowBlur = 15
        g.shadowColor = '#0d2c23'
        const size = portrait ? Math.min(65, H * 0.077) : Math.min(88, H * 0.1)
        const y = portrait ? Math.max(H * 0.341, mapBottom + size * 0.73 + 7) : H * 0.28
        this.text('GO', W / 2, y, size, acid, 'center', cond, 400)
      }
      if (
        !st.practice?.countdown &&
        c.ticks > 145 &&
        c.s <= 0 &&
        c.v === 0 &&
        !c.brakeHold &&
        st.view !== 'watch'
      ) {
        const y = portrait ? Math.max(mapBottom + 6, H * 0.37) : H * 0.37
        rounded(g, W * 0.5 - 99, y, 198, 38, 5, navy)
        this.text(st.gamepad ? 'HOLD RT OR W' : 'HOLD  W  OR  ↑', W * 0.5, y + 19, 14, acid, 'center')
      }
    } else if (race && intro >= 5.2 && !out && !st.capture) {
      g.globalAlpha = smooth(5.2, 5.7, intro)
      if (st.view !== 'watch' && (!st.touch || st.gamepad)) this.bindings(st)
      else {
        const line =
          st.view === 'watch'
            ? 'REPLAY'
            : W < 480
              ? 'AUTO GAS  /  TAP TO STEER'
              : 'AUTO THROTTLE   /   TAP TO STEER'
        const short = W < 480
        const w = Math.min(W - 24, line.length * (short ? 7.1 : 8.36) + 24)
        const x = W * 0.5
        const y = short ? Math.max(32, H * 0.032 + 21) : 31
        rounded(g, x - w / 2, y - 18, w, 36, 5, navy)
        this.text(line, x, y, short ? 11 : 13, light, 'center', mono, 500, w - 22)
      }
    }
    if (st.friend && race) {
      g.globalAlpha = 1
      const { seat, warning, waiting } = st.friend
      if (intro > 5.2 && intro < GO) {
        const p = offset(t.at(c.s), c.u, 1.87, -0.5)
        const anchor = new Vector3(p.x, p.y, p.z).project(world.camera)
        const x = clamp((W * (anchor.x + 1)) / 2, 48, W - 48),
          y = clamp((H * (1 - anchor.y)) / 2 - 10, 76, H - 45)
        g.globalAlpha = smooth(5.2, 5.62, intro)
        const colour = seat ? blueCar : '#cf3213'
        rounded(g, x - 26, y - 14, 52, 28, 6, colour)
        g.beginPath()
        g.moveTo(x - 6, y + 13)
        g.lineTo(x, y + 20)
        g.lineTo(x + 6, y + 13)
        g.fillStyle = colour
        g.fill()
        this.text('YOU', x, y, 13, light, 'center', sans, 600)
      }
      if (st.friend.cover) {
        // Beyond the last trustworthy frame the road and the old order
        // can both be wrong. Only the disconnected seat sees this.
        const fade = st.friend.cover
        g.globalAlpha = fade
        g.fillStyle = '#091f1d'
        g.fillRect(0, 0, W, H)
        g.globalAlpha = smooth(0.24, 1, fade)
        const x = W / 2,
          y = H / 2
        rounded(g, x - 30, y - 58, 60, 28, 6, seat ? blueCar : '#cf3213')
        this.text(colorFor(seat), x, y - 44, 15, light, 'center', sans, 600)
        this.text('Reconnecting…', x, y + 3, 24, paper, 'center', sans, 600)
        this.text('Your seat is reserved.', x, y + 34, 15, '#b6c5c1', 'center', sans, 500)
      } else if (warning || waiting) {
        g.globalAlpha = 1
        const text = warning || 'Finished. Waiting for your friend…'
        const width = Math.min(W - 24, text.length * 8 + 32)
        const underMap = !hidden && intro >= GO && W / H <= 1.1 ? this.mapBox[1] + this.mapBox[3] + 22 : 0
        const y = Math.max(90, H * 0.25, underMap)
        rounded(g, (W - width) / 2, y, width, 32, 6, navy)
        this.text(text, W / 2, y + 16, 13, warning ? acid : light, 'center', sans, 600, width - 12)
      }
    }
    if (st.capture && race && intro > 1.65 && intro < GO) {
      const w = W < 800 ? 155 : 192
      rounded(g, 24, 24, w, 31, 4, navy)
      this.text(
        fitLabel(trackLabel(t.cal.data).toUpperCase(), W < 800 ? 22 : 29),
        24 + w / 2,
        40,
        13,
        light,
        'center',
        mono,
        500,
        w - 12,
      )
    }
    g.restore()
  }
}
