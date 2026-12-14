import { circuitName, fileStem } from './labels.ts'
import { source as circuitSource } from './hud.ts'
import type { World } from './world.ts'
import { clamp } from './calendar.ts'
import { racePath } from './conditions.ts'
import { icon, word } from './shell.ts'
import { createFilm } from './shoot.ts'
import { featuredRace } from './feature.ts'
import { soundtrack } from './reelScore.ts'
import { Replay, pack, MAX_LINK, type Cup } from './replay.ts'
import type { Format } from './clipEncoder.ts'
import './studio.css'

type Exit = (race: boolean) => void
const width = 1280,
  height = 720
const formatTime = (t: number) =>
  '0:' + String(Math.floor(t)).padStart(2, '0') + '.' + (Math.floor(t * 10) % 10)
const trackSound = 'Include sound'
export function openStudio(
  layer: HTMLElement,
  world: World,
  cup: Cup,
  close: Exit,
  external: boolean,
  reduced: boolean,
) {
  const hero = cup.b[0] || cup.a[0],
    opponent = cup.b[0] && cup.a[0]
  const t = world.track
  const featured = featuredRace(cup, opponent, hero)
  const film = createFilm(
    new Replay(t, hero),
    opponent ? new Replay(t, opponent) : undefined,
    true,
    featured,
    hero.demo,
  )
  const high = world.high,
    mask = document.createElement('canvas')
  let href = ''
  try {
    const code = pack(cup)
    const link = location.origin + racePath(location.pathname, '#reel=' + code, world.night)
    if (link.length < MAX_LINK) href = link
  } catch {}
  const root = document.createElement('section')
  root.className = 'studio'
  root.tabIndex = -1
  root.setAttribute('aria-label', 'Race film')
  root.innerHTML = `
    <div class="studio-top">
      <button type="button" data-studio="close">${icon('back')} ${external ? 'Back' : 'Results'}</button>
      ${word}
      <div class="studio-shape">
        <button data-studio="wide" aria-label="Landscape"><i></i>16:9</button>
        <button data-studio="tall" aria-label="Vertical"><i></i>9:16</button>
      </div>
    </div>
    <div class="studio-film">
      <canvas aria-label="Your 18 second replay"></canvas>
    </div>
    <div class="studio-bottom">
      <div class="studio-rail">
        <button data-studio="play" class="only"></button>
        <input type="range" min="0" max="18" value="0" step="0.01" aria-label="Film position">
        <span>0:00.0 / 0:18</span>
        <button data-studio="listen" class="only" aria-label="Enable preview sound">${icon('mute')}</button>
      </div>
      <div class="studio-pad">
        <div class="studio-title">
          <b>${circuitName(t.cal.data)}</b><span>${circuitSource(t).toUpperCase()}  /  ${hero.demo ? 'CPU DRIVER' : 'HIGHLIGHTS'}</span>
        </div>
        <button class="link" data-studio="link" ${href ? '' : 'hidden'}>${icon('link')}Copy film link</button>
        <label><input type="checkbox" checked id="include-score"> ${trackSound}</label>
        <button class="clip-save" data-studio="save" disabled>Checking video…</button>
        ${external ? '<button data-studio="race" class="clip-save race-now">Race the ghost ' + icon('arrow') + '</button>' : ''}
      </div>
      <div class="studio-status" role="status"></div>
    </div>`
  layer.replaceChildren(root)
  root.focus({ preventScroll: true })
  const el = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!
  const button = (id: string) => el<HTMLButtonElement>('[data-studio="' + id + '"]')
  const canvas = el<HTMLCanvasElement>('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })!
  const sound = el<HTMLInputElement>('#include-score')
  const status = el<HTMLElement>('.studio-status')
  const time = el<HTMLInputElement>('[type=range]')
  const playingTime = el<HTMLElement>('.studio-rail span')
  const save = button('save'),
    play = button('play')
  let tall = false,
    current = 0,
    last = 0,
    frame = 0,
    generation = 0
  let dispose = false,
    playing = false,
    listen = false,
    latest = ''
  let renderer: ReturnType<typeof film.init>
  let mix: Promise<AudioBuffer> | undefined,
    audio: AudioContext | undefined,
    source: AudioBufferSourceNode | undefined
  let job: AbortController | undefined, config: Format | undefined
  const encoder = import('./clipEncoder.ts').catch(() => null)
  function note(s: string) {
    status.textContent = s
  }
  const track = () => (mix ??= soundtrack(film))
  function silence() {
    source?.stop()
    source = undefined
  }
  async function align() {
    silence()
    if (!listen || !audio || !playing || dispose) return
    try {
      const buffer = await track()
      if (!listen || !playing || dispose || source) return
      source = audio.createBufferSource()
      source.buffer = buffer
      source.loop = false
      source.connect(audio.destination)
      source.start(0, Math.min(film.duration - 0.001, current))
    } catch {
      listen = false
      note('Sound is unavailable in this browser.')
      button('listen').innerHTML = icon('mute')
    }
  }
  function render(now: number) {
    current = clamp(now, 0, film.duration)
    renderer(current)
    ctx.drawImage(world.renderer.domElement, 0, 0)
    ctx.drawImage(mask, 0, 0)
    time.value = String(current)
    playingTime.textContent = formatTime(current) + ' / 0:18'
  }
  function setPlaying(value: boolean) {
    if (job || dispose) return
    playing = value
    if (value && current >= film.duration) render(0)
    play.innerHTML = icon(playing ? 'pause' : 'play')
    play.setAttribute('aria-label', playing ? 'Pause film' : 'Play film')
    last = performance.now()
    cancelAnimationFrame(frame)
    if (playing) frame = requestAnimationFrame(tick)
    void align()
  }
  function tick(now: number) {
    if (dispose || job || !playing) return
    render(current + Math.max(0, now - last) / 1000)
    last = now
    if (current >= film.duration) {
      setPlaying(false)
      return
    }
    frame = requestAnimationFrame(tick)
  }
  function clearFile() {
    if (latest) URL.revokeObjectURL(latest)
    latest = ''
    note('')
  }
  function ready() {
    save.disabled = false
    save.innerHTML = icon('down') + 'Save ' + config?.ext.toUpperCase()
  }
  async function resize(vertical: boolean) {
    if (job || dispose) return
    clearFile()
    tall = vertical
    canvas.width = tall ? height : width
    canvas.height = tall ? width : height
    root.classList.toggle('vertical', tall)
    button('wide').setAttribute('aria-pressed', String(!tall))
    button('tall').setAttribute('aria-pressed', String(tall))
    renderer = film.init(world, canvas.width, canvas.height, mask, high)
    render(current)
    last = performance.now()
    config = undefined
    save.disabled = true
    const id = ++generation
    const lib = await encoder
    const found = await lib?.capabilities(canvas.width, canvas.height).catch(() => undefined)
    if (dispose || id !== generation) return
    config = found
    sound.closest('label')!.hidden = !config?.audio
    if (config) {
      save.hidden = false
      ready()
      if (!config.audio) note('This browser can export silent video only.')
    } else {
      save.hidden = true
      note(
        'No compatible video encoder. ' +
          (href ? 'Send the film link instead.' : 'Open the replay in a browser with video encoding.'),
      )
    }
  }
  function progress(ratio: number) {
    const n = Math.floor(ratio * 100)
    save.textContent = 'Cancel · ' + n + '%'
    save.style.setProperty('--progress', n + '%')
  }
  async function exportClip() {
    if (job) {
      job.abort()
      return
    }
    if (!config || dispose) return
    const settings = config
    const at = current
    setPlaying(false)
    clearFile()
    const controller = (job = new AbortController())
    const disabled = [button('wide'), button('tall'), button('listen'), play, time, sound]
    disabled.forEach((node) => (node.disabled = true))
    save.classList.add('writing')
    note('Rendering locally. Keep this tab open.')
    progress(0)
    try {
      const lib = await encoder
      if (!lib) throw Error('Video module missing.')
      const mixdown = settings.audio && sound.checked ? await track() : undefined
      if (dispose || controller.signal.aborted) return
      const blob = await lib.encode(
        canvas,
        settings,
        mixdown,
        film.duration,
        render,
        progress,
        controller.signal,
      )
      if (dispose || controller.signal.aborted) return
      const a = document.createElement('a')
      a.href = latest = URL.createObjectURL(blob)
      a.download =
        'git-gp-' + fileStem(t.cal.data) + '-' + (tall ? 'portrait' : 'landscape') + '.' + settings.ext
      a.textContent = 'Download again'
      note('Film ready · ' + (blob.size / 1e6).toFixed(1) + ' MB   ')
      status.append(a)
      a.click()
    } catch {
      if (!dispose)
        note(
          controller.signal.aborted
            ? 'Render cancelled.'
            : 'Export failed. Try a different browser or copy the film link.',
        )
    } finally {
      job = undefined
      if (!dispose) {
        if (controller.signal.aborted) note('Render cancelled.')
        save.classList.remove('writing')
        save.style.removeProperty('--progress')
        disabled.forEach((node) => (node.disabled = false))
        ready()
        render(at)
      }
    }
  }
  function destroy() {
    dispose = true
    job?.abort()
    cancelAnimationFrame(frame)
    silence()
    void audio?.close().catch(() => {})
    clearFile()
    root.remove()
    document.removeEventListener('visibilitychange', visibility)
  }
  const visibility = () => {
    if (document.hidden) setPlaying(false)
  }
  function key(code: string) {
    if (code === 'Escape') close(false)
    else if (!job && code === 'Space' && !(document.activeElement instanceof HTMLButtonElement))
      setPlaying(!playing)
    else if (!job && document.activeElement !== time && (code === 'ArrowLeft' || code === 'ArrowRight')) {
      setPlaying(false)
      render(current + (code === 'ArrowRight' ? 1 : -1) / 30)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(href)
      note('Film link copied. It includes the calendar and recorded inputs.')
    } catch {
      const link = document.createElement('input')
      link.type = 'text'
      link.readOnly = true
      link.value = href
      link.setAttribute('aria-label', 'Film link')
      status.replaceChildren(link)
      link.select()
    }
  }
  button('listen').onclick = () => {
    try {
      audio ??= new AudioContext()
      void audio.resume().catch(() => {})
      listen = !listen
      button('listen').innerHTML = icon(listen ? 'sound' : 'mute')
      button('listen').setAttribute('aria-label', listen ? 'Mute preview' : 'Enable preview sound')
      if (listen && !playing) setPlaying(true)
      else void align()
    } catch {
      note('Preview audio unavailable.')
    }
  }
  time.oninput = () => {
    if (!job) {
      setPlaying(false)
      render(Number(time.value))
    }
  }
  button('wide').onclick = () => void resize(false)
  button('tall').onclick = () => void resize(true)
  play.onclick = canvas.onclick = () => setPlaying(!playing)
  button('link').onclick = copy
  button('close').onclick = () => close(false)
  if (external) button('race').onclick = () => close(true)
  save.onclick = exportClip
  document.addEventListener('visibilitychange', visibility)
  void resize(innerWidth < innerHeight)
  setPlaying(!reduced)
  return { key, destroy }
}
