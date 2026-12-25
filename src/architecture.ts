import { wordmark } from './identity.ts'
import { paddock } from './paddock.ts'
import * as T from 'three'
import { clamp, mix, labels } from './calendar.ts'
import { offset, type Knot, type Course } from './course.ts'
import { MeshBuilder, type Point } from './mesh.ts'
import { TrackLights } from './lighting.ts'
const porcelain = 0xefe9d2,
  metal = 0x799089,
  dark = 0x0b302c,
  lime = 0xd6ff4e,
  coral = 0xff4b23
const color = (c: number) => '#' + c.toString(16).padStart(6, '0')
const pad = (v: number) => ('0' + v).slice(-2)
const pt = (p: Knot, z: number, h: number, d = 0) => offset(p, z, h - z * p.bank, d)
const midpoint = (a: Point, b: Point, t = 0.5) => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
})
type Ink = (g: CanvasRenderingContext2D, w: number, h: number) => void
export type Atlas = ReturnType<typeof labelsAtlas>
function labelsAtlas() {
  const c = document.createElement('canvas')
  const W = 512,
    H = 144
  c.width = 4 * W
  c.height = 14 * H
  const g = c.getContext('2d')!
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  const board = new MeshBuilder(),
    commands: Ink[] = []
  const ids = new Map<string, number>()
  function refresh() {
    commands.forEach((cmd, n) => {
      const x = (n % 4) * W,
        y = Math.floor(n / 4) * H
      g.save()
      g.translate(x, y)
      g.beginPath()
      g.rect(0, 0, W, H)
      g.clip()
      g.fillStyle = color(dark)
      g.fillRect(0, 0, W, H)
      g.textBaseline = 'middle'
      g.textAlign = 'center'
      cmd(g, W, H)
      g.restore()
    })
    tex.needsUpdate = true
  }
  function panel(id: string, corners: Point[], ink: Ink) {
    if (!ids.has(id)) {
      ids.set(id, commands.length)
      commands.push(ink)
    }
    const i = ids.get(id)!,
      x = (i % 4) * W,
      y = Math.floor(i / 4) * H
    const a = (x + 2) / c.width,
      b = (x + W - 2) / c.width,
      u = 1 - (y + 2) / c.height,
      v = 1 - (y + H - 2) / c.height
    const n = board.positions.length / 3
    board.point(corners[0], a, u)
    board.point(corners[1], b, u)
    board.point(corners[2], b, v)
    board.point(corners[3], a, v)
    board.indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  function front(
    id: string,
    p: Knot,
    z: number,
    h: number,
    f: number,
    w: number,
    height: number,
    ink: Ink,
  ) {
    const a = z - w / 2,
      b = z + w / 2,
      u = h + height / 2,
      v = h - height / 2
    panel(id, [pt(p, a, u, f), pt(p, b, u, f), pt(p, b, v, f), pt(p, a, v, f)], ink)
  }
  function flush() {
    refresh()
    const mat = new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide })
    document.fonts.ready.then(refresh)
    return board.mesh(mat)
  }
  return { front, panel, flush, refresh }
}
function monthInk(month: string, year: string): Ink {
  return (g, w, h) => {
    g.strokeStyle = '#b7deb7'
    g.lineWidth = 3
    g.strokeRect(7, 7, w - 14, h - 14)
    g.fillStyle = color(lime)
    g.font = '91px Anton'
    g.fillText(pad(labels.indexOf(month) + 1), 81, h * 0.55)
    g.fillStyle = '#fffbe2'
    g.font = '96px Anton'
    g.fillText(month.toUpperCase(), 261, h * 0.55)
    g.font = '500 26px "IBM Plex Mono"'
    g.fillText(year, 437, 47)
    g.save()
    g.translate(437, 95)
    g.lineWidth = 8
    g.strokeStyle = color(lime)
    g.beginPath()
    g.moveTo(-21, 8)
    g.lineTo(0, -12)
    g.lineTo(21, 8)
    g.stroke()
    g.restore()
  }
}
const logoInk: Ink = (g, w, h) => {
  g.fillStyle = color(porcelain)
  g.fillRect(0, 0, w, h)
  wordmark(g, w / 2, h / 2, h * 0.68, undefined, undefined, true)
}
const bayInk =
  (n: number): Ink =>
  (g, w, h) => {
    g.fillStyle = color(lime)
    g.fillRect(0, 0, w, h)
    g.fillStyle = color(dark)
    g.font = '82px Anton'
    g.fillText(n + ' DAYS OFF', w / 2, h * 0.54, w * 0.92)
  }
const finishInk: Ink = (g, w, h) => {
  g.fillStyle = color(lime)
  g.font = '96px Anton'
  g.fillText('FINISH', w / 2, h * 0.54)
  g.fillStyle = color(porcelain)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 5; j++)
      if ((i + j) % 2 === 0) {
        g.fillRect(i * 29, j * 29, 29, 29)
        g.fillRect(w - (i + 1) * 29, j * 29, 29, 29)
      }
}
function bridge(
  t: Course,
  m: MeshBuilder,
  lit: MeshBuilder,
  atlas: ReturnType<typeof labelsAtlas>,
  night: TrackLights,
) {
  for (const bay of t.crossings) {
    const span = bay.end - bay.s
    if (span < 70) continue
    const h = clamp(span * 0.152, 29, 76)
    const a = bay.s + 0.198 * span,
      b = bay.end - 0.198 * span
    // Cable feet follow the true track frame. The two catenaries and
    // continuous deck share the same station parameter across each bay.
    for (const s of [a, b]) {
      const p = t.at(s)
      night.pool(s, 3, 18, 1.5)
      for (const j of [-1, 1]) {
        const base = pt(p, j * 11.08, -p.y - 0.62),
          knee = pt(p, j * 11.08, 4),
          tip = pt(p, j * 6.9, h)
        m.material(porcelain)
        m.beam(base, knee, 2.36, 8, 1.99)
        m.beam(knee, tip, 1.99, 8, 1.24)
        m.box(midpoint(tip, knee, 0.93), 3.55, 3.4, 3.89, p.yaw)
        m.material(dark).box({ ...base, y: 1.01 }, 7.34, 2.61, 7.03, p.yaw)
        m.material(coral).box({ ...base, y: 2.41 }, 7.41, 0.84, 7.11, p.yaw)
        m.material(0xb6bd9b)
        const lip = (v: Point) => ({
          ...v,
          x: v.x - 1.28 * Math.cos(p.yaw),
          z: v.z - 1.28 * Math.sin(p.yaw),
        })
        m.beam(lip(knee), lip(tip), 0.65, 4, 0.23)
        night.cable.material(0x9affff).beam(pt(p, j * 9.1, 4), pt(p, j * 5.63, h), 0.183, 4)
        night.flare(pt(p, j * 9.04, 4), 3.4, 0x8afffc)
        night.flare({ ...tip, y: tip.y + 1.2 }, 5.34, 0xff4012)
        lit.material(coral)
        lit.beam({ ...tip, y: tip.y - 0.21 }, { ...tip, y: tip.y + 2.91 }, 1.28, 8, 1.09)
        lit
          .material(0xffefd4)
          .beam({ ...tip, y: tip.y + 2.91 }, { ...tip, y: tip.y + 5.41 }, 0.19, 6, 0.105)
        lit.material(lime).box({ ...tip, y: tip.y + 5.54 }, 0.62, 0.66, 0.62)
        for (const k of [1, -1]) {
          const foot = pt(p, j * 11.3, 1, k * 10)
          m.material(porcelain).beam(foot, pt(p, j * 10.76, 10), 0.72, 6, 1.23)
        }
      }
      for (const y of [h * 0.46, h * 0.94]) {
        const width = 22.16 - (8.26 * (y - 4)) / (h - 4)
        m.material(porcelain).box(pt(p, 0, y), 2.37, 2.12, width, p.yaw)
        m.material(dark).box(pt(p, 0, y - 0.73, -1.16), 0.15, 0.21, width, p.yaw)
      }
      m.material(dark).box(pt(p, 0, 7.46), 0.53, 0.51, 21.64, p.yaw)
      m.material(metal).box(pt(p, 0, 7.46), 0.49, 2.45, 8.62, p.yaw)
      atlas.front('bay' + bay.length, p, 0, 7.46, -0.279, 8.48, 2.37, bayInk(bay.length))
      atlas.front('title', p, 0, 7.46, 0.279, -8.48, 2.37, logoInk)
    }
    function chord(i: number, j: number) {
      const p = t.at(i),
        u = clamp((i - a) / (b - a)),
        tail = i < a ? (i - bay.s) / (a - bay.s) : (bay.end - i) / (bay.end - b)
      const height = i < a || i > b ? mix(1, h, clamp(tail)) : h * 0.093 + h * 0.907 * (2 * u - 1) ** 2
      const z = mix(11.52, 6.91, clamp((height - 4) / (h - 4)))
      return pt(p, j * z, height)
    }
    const count = Math.ceil(span / 5.6)
    for (const j of [-1, 1])
      for (let k = 1; k <= count; k++) {
        const s = bay.s + (span * k) / count
        const A = chord(s - span / count, j),
          B = chord(s, j),
          p = t.at(s)
        m.material(dark).beam(A, B, 0.216, 7)
        const inside = (p: Point) => ({ ...p, z: p.z - 0.215 * j })
        night.cable.material(0xffcd77).beam(inside(A), inside(B), 0.117, 4)
        if (k % 2 === 0) night.flare(inside(B), 1.7, 0xffb16c)
        if (j === 1 && k % 5 === 0) night.pool(s, 3, 14, 0.42)
        if (B.y - p.y > 2.3) {
          m.material(0xbed5c6).beam(pt(p, 9.32 * j, 0.16), B, 0.067, 4)
          m.material(0x536a59).box(pt(p, 9.12 * j, 0.92), 0.43, 1.86, 0.41, p.yaw)
        }
      }
  }
}
export function architecture(t: Course) {
  const group = new T.Group(),
    atlas = labelsAtlas()
  const lights = new TrackLights(t.length)
  const m = new MeshBuilder(),
    lit = new MeshBuilder(),
    truss = new MeshBuilder()
  const paint = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  group.add(paddock(t, atlas))
  bridge(t, m, lit, atlas, lights)
  const peak = t.towers.find((b) => b.d.id === t.cal.peak)
  if (peak) {
    const { x, z, dx, dz, h, d } = peak
    const display: Ink = (g, w, h) => {
      g.fillStyle = color(lime)
      g.fillRect(0, 0, w, h)
      g.fillStyle = color(dark)
      g.font = '72px Anton'
      g.fillText(d.label.toUpperCase(), w * 0.25, h * 0.55, w * 0.42)
      g.fillRect(w * 0.495, 8, 2, h - 16)
      g.font = '69px Anton'
      g.fillText('+' + d.n.toLocaleString('en-US'), w * 0.751, h * 0.58, w * 0.425)
    }
    const height = Math.min(h * 0.33, 22)
    const v = Math.min(24, dz * 0.61),
      u = Math.min(24, dx * 0.59)
    const P = (x1: number, y1: number, z1: number) => ({ x: x + x1, y: height + y1, z: z + z1 })
    for (const j of [-1, 1]) {
      atlas.panel(
        'peak',
        [
          P(-u * j, u * 0.281, (dz + 0.41) * j),
          P(u * j, u * 0.281, (dz + 0.41) * j),
          P(u * j, -u * 0.281, (dz + 0.41) * j),
          P(-u * j, -u * 0.281, (dz + 0.41) * j),
        ],
        display,
      )
    }
    atlas.panel(
      'peak',
      [
        P(-dx - 0.41, v * 0.281, -v),
        P(-dx - 0.41, v * 0.281, v),
        P(-dx - 0.41, -v * 0.281, v),
        P(-dx - 0.41, -v * 0.281, -v),
      ],
      display,
    )
  }
  // The streak viaduct. One portal per consecutive active day, including
  // streaks crossing the year boundary. First of equal-length runs wins.
  const streak = t.cal.streak
  if (streak && streak.length >= 3) {
    const l = streak.length
    for (let i = 0; i < l; i++) {
      const p = t.at(t.dayS(streak.start + i))
      lights.pool(p.s, 2, 6.4)
      const bright = i === 0 || i === l - 1
      const h = 9.31 + 1.25 * Math.sin((i / Math.max(1, l - 1)) * Math.PI)
      for (const j of [-1, 1]) {
        const a = offset(p, 9.24 * j, 0.57),
          b = pt(p, 9.22 * j, h - 3),
          c = pt(p, 6 * j, h),
          d = pt(p, 0, h)
        const beam = (v: Point, w: Point) => {
          const front = (q: Point) => ({
            ...q,
            x: q.x - 0.212 * Math.cos(p.yaw),
            z: q.z - 0.212 * Math.sin(p.yaw),
          })
          m.material(0x114238).beam(v, w, bright ? 0.42 : 0.291, 5)
          lit.material(bright ? porcelain : 0xafff57).beam(front(v), front(w), bright ? 0.213 : 0.135, 5)
        }
        beam(a, b)
        beam(b, c)
        beam(c, d)
        lights.flare({ ...c, x: c.x - 0.46 }, 2.22, 0xbaff43)
        if (i) {
          const prev = t.at(t.dayS(streak.start + i - 1))
          const ph = 9.31 + 1.25 * Math.sin(((i - 1) / Math.max(1, l - 1)) * Math.PI)
          truss.material(0x22594f)
          for (const [z, y] of [
            [9.22, -3],
            [6, 0],
            [7.5, -1.17],
          ])
            truss.beam(pt(prev, z * j, ph + y), pt(p, z * j, h + y), 0.109, 4)
        }
      }
      if (!i)
        atlas.front('streak', p, 0, h - 1, -0.51, 7.01, 1.93, (g, w, h) => {
          g.fillStyle = color(lime)
          g.font = '72px Anton'
          g.fillText(l + ' DAY STREAK', w / 2, h * 0.54, w * 0.94)
        })
    }
  }
  // Month nameplates. If a month begins at the line it shares the gantry.
  const signs: number[] = []
  const lowSigns: number[] = []
  const pylons = t.crossings.flatMap((b) => [mix(b.s, b.end, 0.198), mix(b.s, b.end, 0.802)])
  const panels = streak && streak.length >= 3 ? [t.dayS(streak.start), ...pylons] : pylons
  t.cal.months.forEach((d, i) => {
    if (t.dayS(d.id) > t.length - 30) return
    let s = clamp(t.dayS(d.id), 50, t.length - 38)
    for (const port of panels) if (Math.abs(port - s) < 22) s = port + (s >= port ? 22 : -22)
    if (s < 32 || s > t.length - 29) return
    if (signs.some((a) => Math.abs(a - s) < 42)) return
    signs.push(s)
    lights.pool(s, 3, 8, 0.72)
    const p = t.at(s),
      side = i % 2 ? -1 : 1
    const bay = pylons.some((a) => a - s > 0 && a - s < 143)
    if (bay) lowSigns.push(s)
    const z = side * 9.11,
      y = bay ? 5.83 : 7.25,
      x = bay ? 6.27 : 5
    const a = offset(p, z, 0.91),
      b = pt(p, z, y)
    m.material(dark).beam(a, b, 0.168, 8)
    m.beam(b, pt(p, side * (x - 3.31), y), 0.135, 7)
    m.beam(pt(p, z, y - 2.14), pt(p, side * 6.91, y), 0.106, 6)
    m.material(0x92af9e).box(pt(p, side * x, y - 0.33), 0.35, 2.027, 6.935, p.yaw)
    atlas.front(d.date, p, side * x, y - 0.33, -0.188, 6.82, 1.92, monthInk(d.month, d.date.slice(0, 4)))
    atlas.front('title', p, side * x, y - 0.33, 0.188, -6.82, 1.92, logoInk)
    lit.material(coral).box(pt(p, z, y + 0.215), 0.38, 0.29, 0.38, p.yaw)
  })
  // Distance boards belong to the outside rail, before the driver turns
  // in. Keep them clear of the streak portals and bridge anchorages.
  const distances: number[] = []
  if (t.cal.data.generator !== 1)
    for (const turn of t.turns) {
      if (turn.speed > 69) continue
      const side = turn.k > 0 ? -1 : 1
      for (const metres of [100, 50]) {
        const s = turn.s - metres
        if (s < 35 || [...panels, ...signs, ...distances].some((a) => Math.abs(a - s) < 6)) continue
        if (
          streak &&
          streak.length >= 3 &&
          s >= t.dayS(streak.start) - 4 &&
          s <= t.dayS(streak.start + streak.length - 1) + 4
        )
          continue
        distances.push(s)
        const p = t.at(s)
        const height = 2.53 + p.bank * 9.4 * side
        const z = side * 10.13
        m.material(metal).beam(offset(p, side * 9.26, 1), pt(p, side * 9.26, height), 0.103, 6)
        m.material(dark).box(pt(p, z, height), 0.19, 1.73, 3.02, p.yaw)
        atlas.front('brake' + metres, p, z, height, -0.112, 2.91, 1.61, (g, w, h) => {
          g.fillStyle = '#fffbea'
          g.fillRect(0, 0, w, h)
          g.fillStyle = color(coral)
          g.fillRect(6, 0, 25, h)
          g.fillRect(w - 31, 0, 25, h)
          g.fillStyle = '#101f22'
          g.font = '114px Anton'
          g.scale(1.94, 1)
          g.fillText(String(metres), w / 3.88, h * 0.55, 204)
        })
      }
    }
  // Armco direction chevrons and paired, canted marina light standards.
  for (let s = 27; s < t.length; s += 13) {
    const p = t.at(s)
    if (Math.abs(p.k) < 0.00397 || distances.some((a) => Math.abs(a - s) < 6)) continue
    const outer = p.k > 0 ? -1 : 1
    const a = offset(p, outer * 9.11, 2.05)
    const tilt = -outer * 0.43
    m.material(0x101f22).box(a, 0.143, 1.64, 1.155, p.yaw + tilt)
    const P = (z: number, y: number) => ({
      x: a.x - Math.sin(p.yaw + tilt) * z - Math.cos(p.yaw + tilt) * 0.092,
      y: a.y + y,
      z: a.z + Math.cos(p.yaw + tilt) * z - Math.sin(p.yaw + tilt) * 0.092,
    })
    lit.material(lime)
    for (const j of [-1, 1]) {
      lit.face(
        P(outer * 0.446, 0.66 * j),
        P(outer * 0.019, 0.66 * j),
        P(-outer * 0.471, 0),
        P(-outer * 0.071, 0),
      )
    }
    m.material(metal).beam(offset(p, outer * 9.11, 1.06), a, 0.087, 5)
  }
  for (let s = -78; s < t.length + 82; s += 31) {
    const p = t.at(s)
    if (
      signs.some((a) => Math.abs(s - a) < 12) ||
      distances.some((a) => Math.abs(a - s) < 3) ||
      t.crossings.some((g) => s > g.s - 6 && s < g.end + 6)
    )
      continue
    const j = (s + 78) % 62 === 0 ? 1 : -1
    const a = offset(p, 9.19 * j, 0.7),
      b = offset(p, 9.43 * j, 6.64),
      c = offset(p, 8.94 * j, 7.31),
      d = offset(p, 6.93 * j, 7.53)
    truss.material(0x193e38).beam(a, b, 0.132, 6, 0.081)
    truss.beam(b, c, 0.096, 6, 0.076)
    truss.beam(c, d, 0.091, 5, 0.071)
    truss.material(metal).box(offset(p, j * 7.16, 7.54), 0.35, 0.12, 1.61, p.yaw)
    lit.material(0xfff9d5).box(offset(p, j * 7.16, 7.455), 0.32, 0.044, 1.47, p.yaw)
    lights.pool(p.s, j === 1 ? 1 : 0)
    lights.flare(offset(p, j * 7.16, 7.434), 3.89, 0xfff3bb)
  }
  for (const s of [10, t.length]) {
    const p = t.at(s),
      finish = s > 11
    lights.pool(s, 3, 19, 1.47)
    const height = finish ? 7.92 : 6.04
    for (const j of [-1, 1]) {
      const P = (z: number, y: number, f = 0) => pt(p, j * z, y, f)
      const col = finish ? dark : coral
      for (const k of [-1, 1]) {
        m.material(col).beam(P(9.45, -0.72, k * 2.52), P(9.22, height), 0.58, 6, 0.31)
        truss.material(porcelain).beam(P(9.36, 1.39, k * 2.23), P(9.1, height - 1.14), 0.151, 6)
      }
      m.material(dark).box(P(9.35, height * 0.5), 0.79, height, 0.83, p.yaw)
      m.material(dark).box(P(5.8, height), 0.96, 2.11, 6.87, p.yaw)
      atlas.front(
        'title',
        p,
        j * (finish ? 6.79 : 5.97),
        height,
        -0.521,
        finish ? 4.72 : 6.5,
        finish ? 1.44 : 1.86,
        logoInk,
      )
      lit.material(finish ? lime : coral).box(P(9.22, height + 1), 0.92, 0.43, 0.74, p.yaw)
    }
    m.material(dark).box(pt(p, 0, height), 0.945, 2.43, finish ? 11.01 : 6.4, p.yaw)
    m.material(metal).box(pt(p, 0, height + 1.33), 1.28, 0.16, 19.1, p.yaw)
    if (finish) atlas.front('finish', p, 0, height, -0.579, 8.62, 2.443, finishInk)
  }
  const signal = new T.Group()
  const at = t.at(10)
  const lamps: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = []
  for (let i = -2; i <= 2; i++) {
    const point = pt(at, i * 1.17, 6.04, -0.5)
    m.material(0x030c13).beam(point, pt(at, i * 1.17, 6.04, -0.96), 0.565, 24)
    m.material(0x101c1d).beam(
      pt(at, i * 1.17, 6.04, -0.975),
      pt(at, i * 1.17, 6.04, -0.99),
      0.565,
      24,
      0.001,
    )
    const lamp = new T.Mesh(
      new T.PlaneGeometry(2.75, 2.75),
      new T.ShaderMaterial({
        uniforms: { on: { value: 0 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `varying vec2 q;
        void main(){
          q=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
        fragmentShader: `uniform float on;varying vec2 q;
        void main(){
          float d=length(q);
          float led=1.-smoothstep(.2,.465,length(fract(q*14.+.5)-.5));
          float inside=1.-smoothstep(.443,.467,d);
          vec3 glass=mix(vec3(.128,.037,.027)+vec3(.16,.042,.014)*led,vec3(1.,.075,.019)+vec3(.61,.335,.086)*led+vec3(.36,.22,.02)*(1.-smoothstep(0.,.4,d)),on);
          vec3 color=mix(vec3(1.,.075,.011),glass,inside);
          float alpha=inside+(1.-inside)*on*.64*exp(-max(d-.42,0.)*2.83)*(1.-smoothstep(1.,1.33,d));
          gl_FragColor=vec4(color,alpha);
        }`,
      }),
    )
    lamp.position.copy(pt(at, i * 1.17, 6.04, -1.02))
    lamp.rotation.y = -Math.PI / 2 - at.yaw
    lamps.push(lamp)
    signal.add(lamp)
  }
  const model = m.mesh(),
    frame = truss.mesh()
  lights.build()
  group.add(lights.group)
  model.castShadow = true
  frame.castShadow = true
  group.add(model, lit.mesh(paint), frame, signal, atlas.flush())
  function setLights(intensity: Float32Array) {
    lamps.forEach((m, i) => (m.material.uniforms.on.value = intensity[i]))
  }
  return { group, setLights, refresh: atlas.refresh, lights, lowSigns }
}
