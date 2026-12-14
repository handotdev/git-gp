import type { World } from './world.ts'
import { clamp } from './calendar.ts'

import { BLOCK, type Course } from './course.ts'

// SVG distance and animation time share the same scale. The easing changes
// only at the ends, so the tiny driver always sits on the tip of its wake.
function preview(t: Course) {
  const path = t.knots
    .filter((_, i) => i % 8 === 0)
    .map(
      (p, i) =>
        (i ? 'L' : 'M') +
        Math.round(2650 + (100 * p.x) / BLOCK) +
        ' ' +
        Math.round(350 + (100 * p.z) / BLOCK),
    )
    .join('')
  const clock = 'dur="14s" repeatCount="indefinite"'
  const times = 'keyTimes="0;.11;.79;1" calcMode="linear" ' + clock
  return `<svg class="sprint" viewBox="0 0 5300 700" aria-hidden="true">
    <g>
      <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.105;.13;.785;.816;1" ${clock}/>
      <g stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path id="wake" d="${path}" pathLength="1" stroke-dasharray=".28 1" stroke-dashoffset=".28" stroke="#fffdf2" stroke-width="21">
          <animate attributeName="stroke-dashoffset" values=".28;.28;-.72;-.72" ${times}/>
        </path>
        <path d="${path}" pathLength="1" stroke-dasharray=".28 1" stroke-dashoffset=".28" stroke="#f33919" stroke-width="10">
          <animate attributeName="stroke-dashoffset" values=".28;.28;-.72;-.72" ${times}/>
        </path>
      </g>
      <g>
        <animateMotion rotate="auto" keyPoints="0;0;1;1" ${times}><mpath href="#wake"/></animateMotion>
        <g class="racer">
          <path fill="#fffdf2" stroke="#fffdf2" stroke-width="12" stroke-linejoin="round" d="M-62-27h10v-3h24v10h33v7h17v-16h20v4h15v50h-15v4h-20v-16h-17v7h-33v10h-24v-3h-10Z"/>
          <path fill="#082620" d="M-51-31h25v18h-25zM-51 13h25v18h-25zM20-30h22v16h-22zM20 14h22v16h-22zM-42-18h9v36h-9zM23-19h5v38h-5zM36-19h3v38h-3z"/>
          <path fill="#fc3614" d="M-66-26h12v52h-12zM-59-8h26l13-12h26l5 9 47 7v8l-47 7-5 9h-26l-13-12h-26zM43-21l15-4v50l-15-4z"/>
          <ellipse cx="-3" rx="11" ry="9" fill="#10271f"/><circle cx="-6" r="5.6" fill="#fff7e1"/>
        </g>
      </g>
    </g>
  </svg>`
}

type Turntable = Awaited<ReturnType<(typeof import('./showroom.ts'))['showroom']>>

// The Cycles still is the first paint. Only wake the 3D rig if requested.
// Keep the angle even if the user grabs the car before its mesh arrives.
export function cover(container: HTMLElement, world: World, reduced: () => boolean) {
  const page = container.querySelector<HTMLElement>('.home')!
  page.insertAdjacentHTML('beforeend', preview(world.track))
  const animate = () => page.classList.toggle('still', reduced())
  animate()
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
  grip.onpointerenter = (e) => {
    if (e.pointerType === 'mouse') draw()
  }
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
    if (!drag) {
      if (
        !reduced() &&
        e.pointerType === 'mouse' &&
        Math.abs((aim - 54) % 360) < 7 &&
        Math.abs(velocity) < 1
      ) {
        const r = grip.getBoundingClientRect()
        aim = Math.round((aim - 54) / 360) * 360 + 54 + 10 * ((e.clientX - r.left) / r.width - 0.5)
        alt = 13 + 4 * (0.5 - (e.clientY - r.top) / r.height)
        draw()
      }
      return
    }
    if (e.pointerId !== drag.id) return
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
  grip.onpointerleave = () => {
    if (drag || Math.abs(velocity) > 1) return
    const home = Math.round((aim - 54) / 360) * 360 + 54
    if (Math.abs(aim - home) < 7) {
      aim = home
      alt = 13
      draw()
    }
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
    animate,
    reading: (hover: boolean) => page.classList.toggle('reading', hover),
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
