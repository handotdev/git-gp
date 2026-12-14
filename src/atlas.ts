import { fileStem, trackLabel } from './labels.ts'
import * as T from 'three'
import { clamp, weekDays } from './calendar.ts'
import { offset, X, Z, BLOCK, U } from './course.ts'
import type { Car } from './drive.ts'
import { time } from './drive.ts'
import { msAt } from './replay.ts'
import type { Ghost } from './car.ts'
import type { World } from './world.ts'
import type { Trace } from './effects.ts'
import { uniforms } from './sea.ts'
import { wordmark } from './identity.ts'
import { Hud, red, ink, paper, acid } from './hud.ts'
import { button } from './shell.ts'
const fmt = (n: number) => n.toLocaleString('en-US')
const mono = '"IBM Plex Mono",monospace'
// The plan and photo modes use the world on the actual paused tick.
// A true orthographic projection removes the perspective shift at the
// ends of the year. In portrait the start of the road is at the top.
export class AtlasView {
  world: World
  hud: Hud
  car: Car
  other?: Ghost
  trace: Trace
  element: HTMLElement
  selected: number
  mapCamera = new T.OrthographicCamera()
  center = 0
  zoom = 1
  angle = -0.51
  elevation = 0.225
  distance = 7.81
  photo = false
  dirty: () => void
  save: (blob: Blob, name: string) => void
  drag?: { x: number; y: number; anchor: number; a: number; e: number }
  pending = false
  constructor(
    root: HTMLElement,
    hud: Hud,
    c: Car,
    ghost: Ghost | undefined,
    trace: Trace,
    dirty: () => void,
    save: (blob: Blob, name: string) => void,
    photo = false,
  ) {
    this.world = hud.world
    this.hud = hud
    this.car = c
    this.other = ghost
    this.trace = trace
    this.element = root
    this.dirty = dirty
    this.save = save
    this.photo = photo
    const t = this.world.track
    this.selected = t.dayAt(c.s).id
    this.mount()
    this.dirty()
  }
  mount() {
    const photo = this.photo,
      t = this.world.track,
      cal = t.cal
    const btn = (k: string, label: string) => '<button data-atlas="' + k + '">' + label + '</button>'
    const shortcuts = photo
      ? btn('rear', 'Chase') + btn('nose', 'Front') + btn('detail', 'Close-up') + btn('wide', 'Wide')
      : btn('reset', 'Year') +
        btn('current', 'Car') +
        (cal.peak >= 0 ? btn('peak', 'Peak') : '') +
        (cal.streak?.length >= 3 ? btn('streak', 'Streak') : '') +
        (cal.gaps.length ? btn('gap', 'Break') : '')
    this.element.innerHTML = `<div class="map-layout" role="dialog" aria-modal="true" aria-label="${photo ? 'Photo mode' : 'Year map'}" tabindex="-1">
      <div class="pan-area"></div>
      <header>
        <div class="map-heading"><b>${photo ? 'Photo mode' : 'Year map'}</b><span>${trackLabel(cal.data)}  ·  PAUSED</span></div>
        <div class="actions">${button('mapSwitch', photo ? 'Year map' : 'Photo mode', photo ? 'map' : 'camera', 'atlas-button')}${button('resume', 'Resume', 'play', 'atlas-button play')}</div>
      </header>
      <div class="zoom">${button('mapPlus', 'Zoom in', 'plus', 'only')}${button('mapMinus', 'Zoom out', 'minus', 'only')}${button('mapReset', 'Reset view', 'pin', 'only')}</div>
      <footer><div class="map-caption" aria-live="polite"></div>
        <nav>${shortcuts}</nav>
        ${button('mapSave', 'Save shot', 'down', 'atlas-button')}
      </footer>
      </div>`
    const layout = this.element.firstElementChild as HTMLElement
    layout.focus({ preventScroll: true })
    const panel = layout.querySelector('.pan-area') as HTMLElement
    panel.onpointerdown = (e) => {
      this.drag = { x: e.clientX, y: e.clientY, anchor: this.center, a: this.angle, e: this.elevation }
      panel.setPointerCapture(e.pointerId)
    }
    panel.onpointermove = (e) => {
      const start = this.drag
      if (!start) return
      const dx = e.clientX - start.x,
        dy = e.clientY - start.y
      if (photo) {
        this.angle = start.a + dx * 0.009
        this.elevation = clamp(start.e + dy * 0.005, 0.02, 1.439)
      } else {
        this.center = start.anchor - (this.plan.vertical ? dy : dx) / this.plan.scale
        this.constrain()
      }
      this.dirty()
    }
    panel.onpointerup = (e) => {
      if (!photo && this.drag && Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) < 7)
        this.select(e.clientX, e.clientY)
      this.drag = undefined
    }
    panel.onpointercancel = () => {
      this.drag = undefined
    }
    panel.onwheel = (e) => {
      if (e.deltaY) this.adjust(e.deltaY > 0 ? -1 : 1)
      e.preventDefault()
    }
    for (const b of layout.querySelectorAll<HTMLButtonElement>('[data-atlas]'))
      b.onclick = () => this.jump(b.dataset.atlas!)
    this.caption()
  }
  get plan() {
    const { W, H } = this.hud
    const vertical = H > W * 1.17
    const avail = vertical ? Math.max(238, H - 264) : W * 0.923
    const scale = Math.min(
      (avail / (BLOCK * 53)) * this.zoom,
      (vertical ? W * 0.704 : Math.max(120, H - 219)) / (BLOCK * 7.6),
    )
    return { vertical, scale, W, H, x: W / 2, y: vertical ? H / 2 - 19 : H / 2 }
  }
  constrain() {
    const { scale, vertical, W, H } = this.plan
    const limit = Math.max(0, BLOCK * 26.5 - (vertical ? H - 264 : W * 0.923) / scale / 2)
    this.center = clamp(this.center, -limit, limit)
  }
  select(x: number, y: number) {
    const { vertical, scale, x: cx, y: cy } = this.plan
    const col = Math.round(U(this.center + (vertical ? y - cy : x - cx) / scale))
    const row = Math.round(3 + (vertical ? cx - x : y - cy) / (BLOCK * scale))
    const day = 7 * col + row - this.world.track.cal.pad
    if (row < 0 || row > 6 || day < 0 || day > 364) return
    if (day === this.selected && this.zoom === 1) {
      this.zoom = 3
      this.center = X(col)
      this.constrain()
    }
    this.selected = day
    this.dirty()
  }
  jump(mode: string) {
    const t = this.world.track,
      cal = t.cal
    if (this.photo) {
      const params: Record<string, number[]> = {
        rear: [-0.51, 0.225, 7.81],
        nose: [Math.PI - 0.59, 0.15, 7.74],
        detail: [0.325, 0.22, 4.2],
        wide: [0.67, 0.98, 15.6],
      }
      ;[this.angle, this.elevation, this.distance] = params[mode] || params.rear
    } else if (mode === 'reset') {
      this.center = 0
      this.zoom = 1
      this.selected = t.dayAt(this.car.s).id
    } else {
      const span = mode === 'streak' ? cal.streak : mode === 'gap' ? cal.gaps[0] : undefined
      this.selected = span
        ? span.start + Math.floor(span.length * 0.5)
        : mode === 'peak'
          ? cal.peak
          : t.dayAt(this.car.s).id
      this.center = X(cal.days[this.selected].w)
      this.zoom = span ? clamp(365 / (span.length + 38), 1.18, 5) : 5
      this.constrain()
    }
    this.dirty()
  }
  adjust(dir: number) {
    if (this.photo) this.distance = clamp(this.distance * 1.13 ** -dir, 3.14, 22)
    else {
      const { scale, vertical, H, W } = this.plan
      const maximum = ((vertical ? W * 0.704 : Math.max(120, H - 219)) / (BLOCK * 7.6) / scale) * this.zoom
      this.zoom = clamp(this.zoom * 1.54 ** dir, 1, Math.max(1, maximum))
      if (dir > 0) this.center = X(this.world.track.cal.days[this.selected].w)
      this.constrain()
    }
    this.dirty()
  }
  key(code: string) {
    if (['Minus', 'Equal'].includes(code)) this.adjust(code === 'Minus' ? -1 : 1)
    if (!code.startsWith('Arrow')) return
    const dir = code === 'ArrowRight' ? 1 : code === 'ArrowLeft' ? -1 : 0,
      side = code === 'ArrowUp' ? -1 : code === 'ArrowDown' ? 1 : 0
    if (this.photo) {
      this.angle += dir * 0.11
      this.elevation = clamp(this.elevation - side * 0.066, 0.02, 1.439)
    } else {
      this.selected = clamp(this.selected + (this.plan.vertical ? -dir + side * 7 : dir * 7 + side), 0, 364)
      if (this.zoom > 1) this.center = X(this.world.track.cal.days[this.selected].w)
      this.constrain()
    }
    this.dirty()
  }
  caption() {
    const t = this.world.track,
      { cal } = t
    const d = cal.days[this.selected]
    const gap = cal.gaps.find((g) => d.id >= g.start && d.id < g.start + g.length)
    const streak = cal.streak
    let note =
      gap && gap.length >= 14
        ? gap.length + ' days off'
        : d.n
          ? fmt(d.n) + (d.n === 1 ? ' contribution' : ' contributions')
          : 'Open water'
    if (cal.peak === d.id) note += ' · peak'
    else if (streak && streak.length >= 3 && d.id >= streak.start && d.id < streak.start + streak.length)
      note += ' · ' + streak.length + ' day streak'
    const left = this.photo
      ? time(msAt(this.car)) + ' · ' + Math.round(3.6 * this.car.v) + ' km/h'
      : weekDays[d.r] + ' ' + d.label + ', ' + d.date.slice(0, 4)
    const right = this.photo ? 'Drag to orbit' : note
    const box = this.element.querySelector('.map-caption')
    const value = '<b>' + left + '</b><span>' + right + '</span>'
    if (box && box.innerHTML !== value) box.innerHTML = value
  }
  draw() {
    const w = this.world,
      t = w.track,
      c = this.car,
      ctx = this.hud.ctx
    const { W, H } = this.hud
    ctx.clearRect(0, 0, W, H)
    w.stage(c, 7.5, 0, false, this.other, this.trace)
    if (this.photo) {
      const cam = w.camera,
        p = t.at(c.s)
      const length = this.distance * (W / H < 0.73 && this.distance < 13 ? 1.29 : 1),
        a = this.angle
      const v = length * Math.cos(this.elevation)
      const side = clamp(c.u + v * Math.sin(a), -8.25, 8.25)
      const eye = offset(p, side, 0.546 + length * Math.sin(this.elevation), -v * Math.cos(a))
      cam.position.copy(eye)
      cam.near = 0.081
      cam.far = 11600
      cam.fov = W / H < 0.73 ? 63 : 44
      cam.up.set(0, 1, 0)
      const center = offset(p, c.u, 0.65)
      cam.lookAt(center.x, center.y, center.z)
      cam.updateProjectionMatrix()
      w.city.update(1, c.s, w.high, true)
      w.visible(0, w.high, true)
      w.expose(c, this.other, 0.15)
    } else {
      this.constrain()
      const { vertical, scale, x, y } = this.plan
      const cam = this.mapCamera,
        b = BLOCK * scale
      const u = x / scale,
        v = H / (2 * scale)
      const cx = this.center + (vertical ? (H / 2 - y) / scale : 0)
      cam.left = -u
      cam.right = u
      cam.top = v
      cam.bottom = -v
      cam.near = 1
      cam.far = 4800
      cam.position.set(cx, 2430, 0)
      cam.up.set(vertical ? -1 : 0, 0, vertical ? 0 : -1)
      cam.lookAt(cx, 0, 0)
      cam.updateProjectionMatrix()
      w.city.update(1, c.s, false, true)
      w.visible(0, false, true)
      ;(w.scene.fog as T.FogExp2).density = 0
      uniforms.haze.value = 0
      w.ocean.sky.visible = false
      w.ocean.sea.visible = true
      w.coast.group.visible = false
      w.ocean.sea.material.uniforms.reflectionGain.value = 0
      w.renderer.getDrawingBufferSize(w.ocean.sea.material.uniforms.screenSize.value)
      w.renderer.setRenderTarget(null)
      w.renderer.render(w.scene, cam)
      const point = (px: number, pz: number) =>
        [
          x + scale * (vertical ? -pz : px - this.center),
          y + scale * (vertical ? px - this.center : pz),
        ] as const
      const position = (s: number) => {
        const p = t.at(s)
        return point(p.x, p.z)
      }
      ctx.save()
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      for (const d of t.cal.days) {
        const [a, v] = point(X(d.w), Z(d.r)),
          picked = d.id === this.selected
        ctx.strokeStyle = picked ? acid : '#fffef054'
        ctx.lineWidth = picked ? 2.85 : 0.72
        ctx.beginPath()
        ctx.roundRect(a - b * 0.458, v - b * 0.458, b * 0.916, b * 0.916, b * 0.084)
        ctx.stroke()
        if (b > 33) {
          const num = d.label.split(' ')[1],
            sz = Math.min(14, b * 0.26)
          ctx.fillStyle = '#072520cf'
          ctx.beginPath()
          ctx.roundRect(a - b * 0.4, v - b * 0.4, sz * 1.67, sz * 1.33, 3)
          ctx.fill()
          this.hud.text(
            num,
            a - b * 0.4 + sz * 0.825,
            v - b * 0.4 + sz * 0.68,
            sz,
            paper,
            'center',
            mono,
            600,
          )
        }
      }
      let last = -5000
      for (const [i, d] of t.cal.months.entries()) {
        if (!i && t.cal.months.length === 13 && t.cal.months[1].w * b < (vertical ? 22 : 32)) continue
        const [a, v] = point(X(d.w), -3.5 * BLOCK)
        const coord = vertical ? v : a
        if (coord - last < (vertical ? 22 : 32) || coord < 0 || coord > (vertical ? H : W)) continue
        last = coord
        const px = vertical ? x - b * 3.5 - 9 : a,
          py = vertical ? v : v - 16
        ctx.lineWidth = 3
        ctx.strokeStyle = ink
        ctx.textAlign = vertical ? 'right' : 'center'
        ctx.textBaseline = 'middle'
        ctx.font = '500 12px ' + mono
        ctx.strokeText(d.month.toUpperCase(), px, py)
        this.hud.text(d.month.toUpperCase(), px, py, 12, paper, vertical ? 'right' : 'center')
      }
      const route = (limit: number, color: string, width: number) => {
        ctx.beginPath()
        for (let i = 0; i < t.knots.length; i += 4) {
          const p = t.knots[i]
          if (p.s >= limit) break
          ctx.lineTo(...point(p.x, p.z))
        }
        ctx.lineTo(...position(limit))
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.stroke()
      }
      route(t.length, '#052626bd', 5)
      route(t.length, paper, 2.45)
      route(c.s, red, 3.45)
      const dot = (s: number, fill: string, r: number) => {
        const [a, v] = position(s)
        ctx.beginPath()
        ctx.arc(a, v, r, 0, Math.PI * 2)
        ctx.fillStyle = fill
        ctx.fill()
        ctx.lineWidth = 2.3
        ctx.strokeStyle = paper
        ctx.stroke()
      }
      if (this.other) dot(this.other.s, '#1cb6f4', 4.5)
      dot(c.s, red, 6.2)
      ctx.restore()
    }
    this.caption()
  }
  async snapshot() {
    if (this.pending) return
    this.pending = true
    try {
      const world = this.world,
        t = world.track
      const original = world.renderer.getSize(new T.Vector2()),
        W = world.W,
        H = world.H
      const scale = Math.min(2560 / Math.max(W, H), 2.6)
      const out = document.createElement('canvas')
      out.width = Math.round(W * scale)
      out.height = Math.round(H * scale)
      const g = out.getContext('2d')!
      try {
        world.resize(W, H, scale)
        this.draw()
        g.drawImage(world.renderer.domElement, 0, 0, out.width, out.height)
        if (!this.photo) g.drawImage(this.hud.ctx.canvas, 0, 0, out.width, out.height)
      } finally {
        world.resize(W, H, original.x / W)
        this.dirty()
      }
      const x = out.width,
        y = out.height,
        size = Math.min(x, y) * 0.038
      const gradient = g.createLinearGradient(0, y - size * 5, 0, y)
      gradient.addColorStop(0, '#06252600')
      gradient.addColorStop(1, '#031c1eb8')
      g.fillStyle = gradient
      g.fillRect(0, y - size * 5, x, size * 5)
      wordmark(g, size, y - size * 1.68, size * 1.36, paper, red)
      g.fillStyle = paper
      g.font = '500 ' + size * 0.58 + 'px ' + mono
      g.textBaseline = 'middle'
      g.textAlign = 'right'
      const day = t.cal.days[this.photo ? t.dayAt(this.car.s).id : this.selected]
      g.fillText(
        trackLabel(t.cal.data).toUpperCase() + '  /  ' + day.label.toUpperCase(),
        x - size,
        y - size * 1.66,
        x - size * 7,
      )
      const name = 'git-gp-' + fileStem(t.cal.data) + (this.photo ? '-photo.png' : '-year-map.png')
      const result = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/png'))
      if (!result) throw Error('Could not save the photo.')
      this.save(result, name)
    } finally {
      this.pending = false
    }
  }
}
