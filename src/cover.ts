import type { World } from './world.ts'
import { clamp } from './calendar.ts'

type Turntable = Awaited<ReturnType<(typeof import('./showroom.ts'))['showroom']>>

// The Cycles still is the first paint. Only wake the 3D rig if requested.
// Keep the angle even if the user grabs the car before its mesh arrives.
export function cover(container: HTMLElement, world: World, reduced: () => boolean) {
  const node = container.querySelector<HTMLElement>('.marque')!
  const grip = node.querySelector<HTMLElement>('.inspect')!
  let stage: Turntable,
    loading = false,
    closed = false,
    frame = 0,
    last = 0
  let aim = 54,
    az = 54,
    alt = 13,
    elev = 13,
    velocity = 0
  let drag:
    | { id: number; x: number; y: number; az: number; el: number; t: number; prev: number; moved: boolean }
    | undefined
  function step(now: number) {
    frame = 0
    if (!stage || closed) return
    const dt = clamp((now - last) / 1000, 0.001, 0.042)
    last = now
    if (!drag && Math.abs(velocity) > 0.4 && !reduced()) {
      aim += velocity * dt
      velocity *= Math.exp(-5.9 * dt)
    } else if (!drag) velocity = 0
    const k = reduced() ? 1 : 1 - Math.exp(-(drag ? 34 : 10) * dt)
    az += (aim - az) * k
    elev += (alt - elev) * k
    const moving = Math.abs(aim - az) + Math.abs(alt - elev) > 0.012 || (!drag && Math.abs(velocity) > 0.4)
    if (!moving) {
      az = aim
      elev = alt
    }
    stage.render(az, elev)
    grip.setAttribute('aria-valuenow', String(((Math.round(az) % 360) + 360) % 360))
    if (moving) frame = requestAnimationFrame(step)
  }
  function draw() {
    if (closed) return
    if (stage) {
      if (!frame) frame = requestAnimationFrame(step)
    } else if (!loading) {
      loading = true
      import('./showroom.ts')
        .then((m) => m.showroom(node, world))
        .then((table) => {
          if (closed) {
            table?.dispose()
            return
          }
          stage = table
          if (stage) draw()
        })
        .catch(() => {
          // The printed cover and the race remain usable on a GPU without
          // a spare context, or if a secondary texture fails to download.
          grip.hidden = true
        })
    }
  }
  const turn = (x: number) => (x / Math.max(285, grip.clientWidth)) * 218
  grip.onpointerdown = (e) => {
    if (drag || e.button !== 0) return
    grip.setPointerCapture(e.pointerId)
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      az,
      el: elev,
      t: e.timeStamp,
      prev: e.clientX,
      moved: false,
    }
    aim = az
    alt = elev
    velocity = 0
    draw()
  }
  grip.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    drag.moved ||= Math.hypot(dx, dy) > 5
    if (!drag.moved) return
    const ms = e.timeStamp - drag.t
    if (ms > 0) velocity = clamp(velocity * 0.44 + (turn(e.clientX - drag.prev) * 560) / ms, -530, 530)
    drag.prev = e.clientX
    drag.t = e.timeStamp
    aim = drag.az + turn(dx)
    alt = clamp(drag.el + turn(dy) * 0.4, 4, 51)
    draw()
  }
  function release(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    if (!drag.moved && e.type === 'pointerup') {
      const index = Math.round((aim - 54) / 90)
      aim = (index + 1) * 90 + 54
      alt = 13
    }
    if (e.timeStamp - drag.t > 70 || e.type !== 'pointerup') velocity = 0
    drag = undefined
    draw()
  }
  grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = release
  grip.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        aim += 15
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        aim -= 15
        break
      case 'Home':
        aim = Math.round((aim - 54) / 360) * 360 + 54
        alt = 13
        break
      case 'End':
        aim = 360
        alt = 13
        break
      case ' ':
      case 'Enter':
        aim += 90
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    velocity = 0
    draw()
  }
  return {
    light: () => {
      if (stage || world.night) draw()
    },
    dispose() {
      closed = true
      cancelAnimationFrame(frame)
      stage?.dispose()
    },
  }
}
