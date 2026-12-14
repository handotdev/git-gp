import { trackLabel } from './labels.ts'
import { gap, time } from './drive.ts'
import { button, word, icon } from './shell.ts'
import { meter, acid, paper } from './hud.ts'
import { clamp } from './calendar.ts'
import { sectors } from './splits.ts'
import type { Replay } from './replay.ts'
import './timing.css'
type Watch = (s: number) => void

const blue = '#82dbee'
const integer = (v: number) => Math.round(v).toLocaleString('en-US')
const seconds = (ms: number) => (ms / 1000).toFixed(3)
const label = (v: number) => (v > 0 ? 'loss' : v < 0 ? 'gain' : '')
const sign = (v: number) => '<span class="' + label(v) + '">' + gap(v) + '</span>'
export function raceData(
  layer: HTMLElement,
  run: Replay,
  rival: Replay | undefined,
  peer: string,
  watch: Watch,
  practice: Watch,
  station?: number,
) {
  const { parts, boosts, contacts, focus, swing, at } = sectors(run, rival)
  const t = run.track,
    c = run.result,
    cal = t.cal
  const range = integer(c.peak * 3.6) + ' km/h'
  const row = (title: string, value: string) => '<div><dt>' + title + '</dt><dd>' + value + '</dd></div>'
  const heading = trackLabel(cal.data)
  const action = button('close', 'Results', 'back')
  const sub =
    rival && swing.delta
      ? (swing.delta > 0 ? 'Most time lost' : 'Biggest gain') +
        ' · ' +
        swing.label +
        ' · ' +
        seconds(Math.abs(swing.delta)) +
        ' s'
      : contacts.length
        ? 'First rail contact · ' + t.dayAt(contacts[0]).label
        : 'Top speed · ' + t.dayAt(focus).label + ' · ' + range
  const box = document.createElement('section')
  box.className = 'timing'
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', 'Race data')
  box.tabIndex = -1
  box.innerHTML = `
    <div class="timing-page">
      <div class="slip-head">
        ${action}
        ${word}
        <div class="timing-handle">${heading}</div>
      </div>
      <div class="slip-main">
        <div class="slip-race">
          <div class="overline">${icon('speed')} ${meter(t.length)} &nbsp; / &nbsp; ${cal.range}</div>
          <div class="slip-hero">
            <h2>Race data</h2>
            <b>${time(c.finish)}</b>
          </div>
          <dl class="slip-kpis">
            ${row('Top speed', range)}
            ${row('Boosts', String(boosts.length).padStart(2, '0'))}
            ${row('Rail hits', String(contacts.length).padStart(2, '0'))}
            ${rival ? row('vs ' + peer, sign(c.finish - rival.result.finish) + ' s') : row('Turns', String(t.turns.length))}
          </dl>
          <div class="slip-figure">
            <div class="slip-key">
              <strong>Speed <small>KM/H</small></strong>
              <span class="mine">You</span>
              ${rival ? '<span class="peer" title="' + peer + '"><b>' + peer + '</b></span>' : ''}
              ${boosts.length ? '<span class="burst">Boost</span>' : ''}
              ${contacts.length ? '<span class="rail">Hit</span>' : ''}
            </div>
            <div class="slip-plot">
              <canvas aria-hidden="true"></canvas>
              <input type="range" aria-label="Select position on track" min="0" max="${t.length}" step="any" value="0">
            </div>
            <div class="slip-date">
              <div class="slip-position"></div>
              <div class="slip-choices">
                <button class="slip-watch">${icon('play')}Watch here</button>
                <button class="slip-practice" title="Drive 420 metres against your old line">${icon('repeat')}Practice</button>
              </div>
            </div>
          </div>
          <button class="insight">${icon('pin')} ${sub} ${icon('arrow')}</button>
        </div>
        <div class="slip-months">
          <div class="slip-title">Sector times <span>SECONDS</span></div>
          <div class="slip-table">
            <div class="slip-line"><span>Month</span><span>You</span>${rival ? '<span class="comparison" title="' + peer + '">' + peer + '</span><span aria-label="Time difference">± s</span>' : '<span>KM/H</span><span>Boosts</span>'}<span></span></div>
            ${parts
              .map(
                (p) => `<button class="slip-line" aria-label="Replay ${p.label}, ${seconds(p.own)} seconds">
              <span>${p.label}</span><span>${seconds(p.own)}</span>
              ${p.peer !== undefined ? '<span>' + seconds(p.peer) + '</span>' + sign(p.delta) : '<span>' + integer(p.peak * 3.6) + '</span><span>' + p.boosts + '</span>'}
              <span>${icon('play')}</span>
            </button>`,
              )
              .join('')}
          </div>
          <p>Pick a month to replay it. Times include partial months.</p>
        </div>
      </div>
    </div>`
  layer.replaceChildren(box)
  box.focus({ preventScroll: true })
  const cursor = box.querySelector('input')!
  const canvas = box.querySelector('canvas')!
  const g = canvas.getContext('2d')!
  const stamp = box.querySelector('.slip-position')!
  const rows = Array.from(box.querySelectorAll<HTMLButtonElement>('button.slip-line'))
  const data = Array.from({ length: 1401 }, (_, i) => at((t.length * i) / 1400))
  const hot = box.querySelector<HTMLButtonElement>('.insight')!
  const play = box.querySelector<HTMLButtonElement>('.slip-watch')!
  let current = station ?? focus
  rows.forEach((row, i) => {
    row.onclick = () => watch(parts[i].a)
    row.onmouseenter = () => look(parts[i].a)
    row.onfocus = () => look(parts[i].a)
  })
  play.onclick = () => watch(current)
  box.querySelector<HTMLButtonElement>('.slip-practice')!.onclick = () => practice(current)
  hot.onclick = () => watch(focus)
  cursor.oninput = () => look(Number(cursor.value))
  cursor.onkeydown = (e) => {
    const direction =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown'
        ? -1
        : e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? 1
          : 0
    if (direction) {
      e.preventDefault()
      look(clamp(current + (e.shiftKey ? 200 : 18) * direction, 0, t.length))
    }
  }
  function look(s: number) {
    current = s
    const sample = at(s)
    const elapsed = time(sample.ms)
    const pos = integer(sample.s) + ' m',
      v = integer(sample.speed) + ' km/h'
    const diff =
      sample.other !== undefined ? sign(Math.round(sample.ms) - Math.round(sample.other)) + ' s' : ''
    const day = sample.day.label
    cursor.value = String(s)
    cursor.setAttribute('aria-valuetext', day + ' at ' + pos + ', ' + v)
    stamp.innerHTML =
      '<b>' +
      day +
      '</b><span>' +
      pos +
      '</span><span>' +
      elapsed +
      '</span><strong>' +
      v +
      '</strong>' +
      diff
    const i = parts.findIndex((p, j) => s < p.b || j === parts.length - 1)
    rows.forEach((el, index) => el.classList.toggle('focused', i === index))
    draw(sample, parts[i])
  }
  function draw(point: ReturnType<typeof at>, sector: (typeof parts)[number]) {
    const { width: W, height: H } = canvas.getBoundingClientRect()
    if (W < 10 || H < 10) return
    const zoom = Math.min(devicePixelRatio, 2.5)
    if (canvas.width !== Math.round(W * zoom) || canvas.height !== Math.round(H * zoom)) {
      canvas.width = Math.round(W * zoom)
      canvas.height = Math.round(H * zoom)
    }
    g.setTransform(zoom, 0, 0, zoom, 0, 0)
    g.clearRect(0, 0, W, H)
    const left = 33,
      right = W - 4,
      start = 12,
      end = H - 29
    const X = (s: number) => left + (right - left) * (s / t.length)
    const Y = (v: number) => end - (v / 320) * (end - start)
    const line = (x: number, y: number, xx: number, yy: number, c: string, w = 1) => {
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(xx, yy)
      g.strokeStyle = c
      g.lineWidth = w
      g.stroke()
    }
    g.fillStyle = 'rgba(208,255,100,.07)'
    g.fillRect(X(sector.a), start, X(sector.b) - X(sector.a), end - start)
    g.font = '500 11px "IBM Plex Mono"'
    g.textBaseline = 'middle'
    for (let v = 0; v <= 300; v += 100) {
      g.textAlign = 'right'
      g.fillStyle = '#cfdfd6'
      g.fillText(String(v), left - 10, Y(v))
      line(left, Y(v), right, Y(v), '#fffdea32')
    }
    let last = -90
    for (const p of parts) {
      line(X(p.a), start, X(p.a), end, '#fffdea16')
      if (X(p.a) - last < (W < 420 ? 34 : 31) || X(p.a) > right - 23) continue
      g.textAlign = 'left'
      g.fillStyle = '#b3c9c0'
      g.fillText(p.label.slice(0, 3).toUpperCase(), X(p.a), H - 11)
      last = X(p.a)
    }
    const trace = (key: 'speed' | 'peer', color: string, weight: number) => {
      g.beginPath()
      for (const p of data) g.lineTo(X(p.s), Y(p[key]!))
      g.strokeStyle = color
      g.lineWidth = weight
      g.lineJoin = 'round'
      g.stroke()
      if (key === 'speed') {
        g.lineTo(right, end)
        g.lineTo(left, end)
        g.closePath()
        const fill = g.createLinearGradient(0, start, 0, end)
        fill.addColorStop(0, '#cbf85326')
        fill.addColorStop(1, '#bbec5922')
        g.fillStyle = fill
        g.fill()
      }
    }
    if (rival) trace('peer', blue, 2)
    trace('speed', acid, 1.94)
    function dot(s: number, y: number, color: string, r: number) {
      g.fillStyle = color
      g.beginPath()
      g.arc(X(s), Y(y), r, 0, Math.PI * 2)
      g.fill()
      g.lineWidth = 1.36
      g.strokeStyle = '#072b25'
      g.stroke()
    }
    for (const s of boosts) dot(s, at(s).speed, paper, 3.39)
    for (const s of contacts) dot(s, at(s).speed, '#ff5734', 4)
    const x = X(point.s)
    line(x, start, x, end, '#f8f7daae', 1.31)
    if (point.peer !== undefined) dot(point.s, point.peer, blue, 4)
    dot(point.s, point.speed, acid, 5.5)
  }
  const resize = new ResizeObserver(() => look(current))
  resize.observe(canvas)
  look(current)
  return () => resize.disconnect()
}
