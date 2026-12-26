import { circuitName, fileStem, TODAYS_RECORD } from './labels.ts'
import { steeringStep } from './steering.ts'
import { gridPhase, GO } from './grid.ts'
import { pace } from './pace.ts'
import { championship, Championship, NEW_RECORD } from './records.ts'
import { resumeClaim, signIn } from './claim.ts'
import { AtlasView } from './atlas.ts'
import { raceData } from './timing.ts'
import { Practice } from './practice.ts'
import { caption } from './invite.ts'
import { racePath, userName } from './conditions.ts'
import { Pad } from './gamepad.ts'
import { viewfinder } from './cameras.ts'
import { createMirror } from './mirror.ts'
import { Review, type Lead } from './review.ts'
import { startAudio, soundFrame, clickSound } from './sound.ts'
import { graphic } from './poster.ts'
import { mountShare, shareSheet } from './share.ts'
import { Friend } from './friend.ts'
import type { Garage } from './garage.ts'
import type { Car } from './drive.ts'
import { grid } from './contact.ts'
import { Room } from './live.ts'
import { demo, handleOK, importYear, year, sameYear, clamp, smooth, type Year } from './calendar.ts'
import { course, check } from './course.ts'
import { DT, MAX_TICKS, inReverse, time, pilot, start, type Input } from './drive.ts'
import {
  Recorder,
  Replay,
  event,
  msAt,
  pack,
  unpack,
  id,
  battle,
  MAX_REPLAY,
  MAX_LINK,
  type Cup,
  type Race,
} from './replay.ts'
import { World } from './world.ts'
import { finishWidth } from './director.ts'
import { Hud, type Status } from './hud.ts'
import {
  button,
  btn,
  actions,
  icon,
  modal,
  readyPage,
  raceTools,
  cupPage,
  config,
  guide,
  pause,
  raceMenu,
} from './shell.ts'
import { results, liveResults, scores } from './results.ts'
import { mountNavigation } from './navigation.ts'
import { capture, type RaceDetails } from './analytics.ts'

const $ = (s: string) => document.getElementById(s)!
const screen = $('screen') as HTMLCanvasElement,
  ui = $('ui'),
  overlay = $('overlay'),
  toast = $('toast')
function unavailable(reason: string) {
  ui.inert = true
  overlay.innerHTML = modal(
    '<div class="overline">git.gp</div><h2>Off the grid</h2><p>' +
      reason +
      '</p><video controls playsinline preload="metadata" poster="/og.jpg" src="/sundaze.mp4" aria-label="Race film"></video>' +
      actions(btn('retry', 'Try again', 'repeat') + '<a href="/sundaze.mp4">Open race film</a>'),
    true,
  )
  overlay.querySelector('button')!.onclick = () => location.reload()
}
// The timing beam removes a car from physics. Continue rolling visibly
// onto the paved runoff rather than parking it in the other driver's way.
function runOff(c: Car, seconds: number): Car {
  if (!c.finish) return c
  const age = Math.max(0, seconds - c.finish / 1000)
  const ratio = 1 - Math.exp((-age * Math.max(12, c.v)) / 65)
  const travel = 65 * ratio
  return {
    ...c,
    s: c.s + travel,
    dist: c.dist + travel,
    u: c.u + (Math.sign(c.u || 1) * 5.9 - c.u) * smooth(4, 46, travel),
    v: c.v * (1 - ratio),
    turn: 0,
    side: 0,
    slip: 0,
    slowYaw: 0,
    yawOffset: 0,
    boost: 0,
    accel: -12,
  }
}
export function startGame(landing: () => void, physical: Set<string>) {
  const pad = new Pad()
  const mirror = createMirror()
  // Queue deliberate recoveries for one tick without aliasing a keyboard code.
  const recovery = Symbol('recover')
  const inputs = new Set<string | typeof recovery>(),
    touches = new Map<number, string>()
  function restoreKeys() {
    for (const key of physical) inputs.add(key)
  }
  const saved = (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  }
  const save = (k: string, s: string) => {
    try {
      localStorage.setItem(k, s)
    } catch {}
  }
  const initial = new URLSearchParams(location.search)
  const night = initial.has('night')
    ? initial.get('night') === '1'
    : !location.hash && !initial.size && saved('gp.night') === '1'
  const pref = {
    night,
    ghost: saved('gp.ghost') !== '0',
    music: saved('gp.music') !== '0',
    sound: saved('gp.sound') === '1',
    motion:
      saved('gp.motion') === null
        ? matchMedia('(prefers-reduced-motion: reduce)').matches
        : saved('gp.motion') === '1',
    gas: saved('gp.gas') === '1',
    quality: saved('gp.quality') || 'Auto',
  }
  const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
  let friend: Friend | undefined
  let room: Room | undefined,
    roomCode = '',
    liveLeg = 0
  let example = 0,
    cup = event([demo()]),
    leg = 0,
    slot: 'a' | 'b' = 'a'
  let track = course(cup.tracks[0]),
    driver = new Recorder(track),
    target: Replay | undefined,
    historyRun: Replay | undefined
  let watching: Race | undefined, atlas: AtlasView | undefined
  let trialTarget: string | undefined
  let league: Championship | undefined, rankedGhost: string | undefined
  let rollover: number | undefined
  const series = () => (league?.cup === cup ? league : undefined)
  let restart = false
  function raceDetails(): RaceDetails {
    const track_type = track.cal.data.origin
    if (room) return { track_type, race_mode: 'live' }
    if (series()) return { track_type, race_mode: 'daily' }
    if (cup.tracks.length === 2) return { track_type, race_mode: 'home_away' }
    return { track_type, race_mode: slot === 'b' ? 'challenge' : 'solo' }
  }
  let review: Review | undefined,
    onboard = false,
    returnLeg = 0
  let releaseChart: (() => void) | undefined,
    chartStation = 0,
    chartLabel = '',
    chartGhost: Replay | undefined
  let practice: Practice | undefined
  let studio: ReturnType<(typeof import('./studio.ts'))['openStudio']> | undefined
  let view: Status['view'] = 'home',
    dialog = '',
    paused = false,
    manual = false,
    hover = -1,
    dirty = true
  let intro = -1,
    gridTime = 0,
    gridDuration = 0,
    outro = 0,
    clock = 0,
    acc = 0,
    elapsed = 0,
    watchTime = 0,
    isBest = false,
    returnTo = 'podium'
  let scale = 1,
    dpr = 1,
    notify = 0,
    slow = 0,
    fast = 0
  let world: World, hud: Hud
  let origin: DOMRect | undefined
  let graphics: Promise<void> | undefined
  let readyToPrime = false,
    primed = false
  function assets() {
    if (graphics) return graphics
    graphics = prepareGraphics()
    graphics.catch(() =>
      unavailable(
        world
          ? 'We couldn’t load the car. Check your connection and try again.'
          : 'This game needs WebGL 2. Enable hardware acceleration or try a different browser. You can still watch the race here.',
      ),
    )
    return graphics
  }
  async function prepareGraphics() {
    world = new World(screen)
    hud = new Hud($('hud') as HTMLCanvasElement, world)
    world.night = pref.night
    resize()
    world.load(track)
    await Promise.all([
      world.cars.ready,
      Promise.allSettled([
        document.fonts.load('500 15px "IBM Plex Mono"'),
        document.fonts.load('400 20px Anton'),
        document.fonts.load('610 65px "Rethink Sans"'),
        document.fonts.load('700 60px "Instrument Sans"'),
      ]),
    ])
    world.circuit.refresh()
    readyToPrime = true
    dirty = true
  }
  // Auto can switch from the lens buffer to the canvas on a slow
  // device. Those shaders have different colour output. Warm them with
  // the actual driving materials here, before the first braking zone.
  function primeCanvas() {
    if (world.high && pref.quality === 'Auto') world.renderer.render(world.scene, world.camera)
  }
  // A fresh calendar replaces materials and
  // their GPU programs. Prepare those passes once per world, including
  // the direct road, shadow, reflection and rear-facing paths.
  function prime() {
    if (!readyToPrime || primed || manual || studio || document.hidden) return
    const car = start()
    const ghost = { ...car, s: -12 }
    world.frame(car, 6.99, 0, pref.motion, ghost)
    if (!friend) primeCanvas()
    mirror(world, car, ghost, true)
    if (world.high) world.frame(car, 2.41)
    world.frame(car, 2.08)
    primed = true
  }
  function resize() {
    if (studio || !world) return
    const W = innerWidth,
      H = innerHeight
    dpr = Math.min(devicePixelRatio, 2.4)
    hud.resize(W, H, dpr)
    document.documentElement.style.setProperty('--grid-height', (finishWidth(W, H) * 7) / 53 + 'px')
    const max =
      pref.quality === 'Low' ? 950000 : pref.quality === 'High' ? 4800000 : touch ? 1380000 : 3270000
    const desired = Math.min(dpr, Math.sqrt(max / (W * H)))
    const ratio = pref.quality === 'Auto' ? desired * scale : desired
    world.resize(W, H, ratio)
    world.high = pref.quality === 'High' || (pref.quality === 'Auto' && !touch && scale > 0.78)
    dirty = true
  }
  resize()
  addEventListener('resize', resize)
  function message(text: string) {
    clearTimeout(notify)
    const node = document.createElement('span')
    node.textContent = text
    toast.replaceChildren(node)
    notify = window.setTimeout(() => toast.replaceChildren(), 4600)
  }
  const safe = (error: unknown) =>
    message(error instanceof Error ? error.message : 'Could not open that circuit.')
  const racing = () => view === 'race' || view === 'watch'
  function clearAtlas() {
    if (atlas) {
      ui.style.visibility = ''
      atlas = undefined
      dirty = true
    }
  }
  function popup(body: string, name: string, locked = false) {
    clearAtlas()
    overlay.innerHTML = modal(body, locked || name === 'pause')
    overlay.firstElementChild!.setAttribute('data-dialog', name)
    dialog = name
    ui.inert = true
    const article = overlay.querySelector('article')!
    const title = article.querySelector('h2,h1')
    if (title) {
      title.id ||= 'dialog-title'
      article.setAttribute('aria-labelledby', title.id)
    }
    article.focus({ preventScroll: true })
  }
  function hide() {
    releaseChart?.()
    releaseChart = undefined
    if (studio) {
      studio.destroy()
      studio = undefined
      resize()
    }
    clearAtlas()
    overlay.replaceChildren()
    dialog = ''
    ui.inert = false
  }
  function rest() {
    if (room || dialog === 'timeout') return
    if (dialog === 'practiceEnd') {
      endPractice()
      return
    }
    if (paused && dialog !== 'pause') {
      showPause()
      return
    }
    hide()
    if (view === 'home') ui.querySelector<HTMLButtonElement>('.toggle')?.focus({ preventScroll: true })
    paused = false
    inputs.clear()
    if (racing()) restoreKeys()
    clock = performance.now()
    dirty = true
  }
  function setTrack(y: Year) {
    if (sameYear(y, track.cal.data)) return
    const t = course(y)
    if (!check(t).valid) throw Error('This course failed a geometry check.')
    track = t
    if (!world) return
    world.load(t)
    primed = false
    if (document.fonts.status === 'loaded') world.circuit.refresh()
    dirty = true
  }
  const urlFor = (hash = '') => location.origin + racePath(hash, pref.night)
  function route(hash = '') {
    // Safari can temporarily rate-limit history updates on fast restarts.
    const next = racePath(hash, pref.night)
    if (next === location.pathname + location.search + location.hash) return
    try {
      history.replaceState(null, '', next)
    } catch {}
  }
  function sync() {
    if (room || friend) return
    if (series() && view === 'race' && !practice) return route('/' + cup.tracks[0].handle.toLowerCase())
    const state = view === 'ready' ? 'grid' : view === 'podium' ? 'finish' : 'run'
    try {
      const data = pack(cup)
      if (data.length < MAX_LINK) {
        const kind = state === 'finish' && series() ? 'record' : state
        return route('#' + kind + '=' + slot + leg + '.' + data)
      }
    } catch {}
    route()
    if (state === 'finish')
      message('Too much replay data to restore on refresh. Save a replay before leaving.')
  }
  // The landing page is entirely DOM. Wake the game loop only when
  // there is a game screen to paint, including after a return home.
  let animating = false
  function display(markup: string) {
    clearTimeout(rollover)
    ui.innerHTML = markup
    if (!animating) {
      animating = true
      requestAnimationFrame(animate)
    }
  }
  function home(updateLocation = true) {
    clearTimeout(rollover)
    league = undefined
    rankedGhost = undefined
    practice = undefined
    dropRoom()
    toast.replaceChildren()
    hide()
    view = 'home'
    document.body.style.cursor = ''
    hover = -1
    paused = false
    manual = false
    outro = 0
    intro = -1
    inputs.clear()
    touches.clear()
    slot = 'a'
    leg = 0
    target = undefined
    historyRun = undefined
    isBest = false
    review = undefined
    cup = event([demo(example)])
    setTrack(cup.tracks[0])
    driver = new Recorder(track)
    landing()
    dirty = true
    if (updateLocation) route()
    markNight()
  }
  function best(t = track): Race | undefined {
    try {
      const data = saved(id(t.cal.data))
      if (data) return unpack(data).a[0]
    } catch {}
  }
  function prep(c: Cup, who: 'a' | 'b', n: number) {
    hide()
    hover = -1
    intro = -1
    outro = 0
    view = 'ready'
    paused = false
    cup = c
    slot = who
    leg = n
    target = undefined
    historyRun = undefined
    review = undefined
    isBest = false
    setTrack(cup.tracks[leg])
    driver = new Recorder(track)
    display(readyPage(cup, pref.sound, leg, slot, leg > 0))
    markNight()
    dirty = true
    sync()
  }
  let steering = 0
  function remap() {
    steering = 0
    inputs.clear()
    touches.clear()
    const buttons = ui.querySelectorAll('.held')
    buttons.forEach((b) => b.classList.remove('held'))
  }
  function seek(ms: number) {
    if (!review || !historyRun) return
    intro = GO
    ui.firstElementChild?.classList.add('go')
    watchTime = ms
    elapsed = ms / 1000
    driver.car = historyRun.frame(ms)
    review.update(ms)
    acc = 0
    dirty = true
    clock = performance.now()
    if (manual) render()
  }
  function play(fromGrid = false, watch?: Race, lead?: Lead) {
    // Never move the road under a running car. A restart, including R
    // and gamepad restarts, should load the new day through the profile.
    if (fromGrid && !watch && !room && series()?.expired) {
      location.replace(urlFor('/' + cup.tracks[0].handle.toLowerCase()))
      return
    }
    // Only seeking a recorded race can bypass the live start signal.
    const instant = fromGrid && !!watch
    restart = fromGrid
    practice = undefined
    document.body.style.cursor = ''
    watching = watch
    toast.replaceChildren()
    if (watch && view !== 'watch') {
      returnTo = lead ? 'scores' : view === 'ready' ? 'ready' : 'podium'
      returnLeg = lead ? 1 : leg
    }
    hide()
    remap()
    restoreKeys()
    if (pref.sound) startAudio()
    setTrack(cup.tracks[leg])
    if (!fromGrid && !primed) {
      prime()
      // Restore the real grid before any animated elements can appear.
      if (primed) world.frame(start(), -1)
    }
    origin =
      view === 'home' && !pref.motion && !manual && !fromGrid
        ? ui.querySelector('.signature')?.getClientRects()[0]
        : undefined
    view = watch ? 'watch' : 'race'
    paused = false
    gridDuration = room?.gridDuration ?? 9.3 + Math.random() * 1.8
    gridTime = instant ? gridDuration : fromGrid || pref.motion ? 5.5 : 0
    intro = gridPhase(gridTime, gridDuration)
    outro = 0
    acc = 0
    elapsed = 0
    watchTime = 0
    hover = -1
    dirty = true
    if (!watch) isBest = false
    driver = new Recorder(track)
    const ranked = !watch && !room ? series() : undefined
    const ghost = ranked ? ranked.best : cup[slot === 'a' ? 'b' : 'a'][leg] || (!watch ? best() : undefined)
    rankedGhost = ranked && ghost ? ranked.leader : undefined
    trialTarget = ranked
      ? ghost
        ? [TODAYS_RECORD.toUpperCase(), time(ghost.ms), ranked.driver ? ranked.leader : '']
            .filter(Boolean)
            .join('  ')
        : undefined
      : !watch && !room && cup.tracks.length === 1 && !cup.b.length && slot === 'a'
        ? pace(track, ghost?.ms).target
        : undefined
    target = !room && ghost && ghost !== watch ? new Replay(track, ghost) : undefined
    historyRun = watch ? new Replay(track, watch) : undefined
    display(raceTools(touch, !!watch, room ? 'room' : 'solo'))
    review = historyRun
      ? new Review(
          ui.firstElementChild!,
          historyRun,
          seek,
          () => {
            dirty = true
          },
          lead,
        )
      : undefined
    if (instant) ui.firstElementChild!.classList.add('go')
    if (lead) review?.jumpLead()
    if (!watch) sync()
    clock = performance.now()
  }
  async function solo(y: Year, entry?: Championship) {
    if (!(await carOnPage())) return
    league = entry
    cup = entry?.cup ?? event([y])
    leg = 0
    slot = 'a'
    play()
  }
  function showStanding() {
    const ranked = series()
    const label = ui.querySelector<HTMLElement>('.finish .lap-status')
    const note = ui.querySelector('.finish .lap-note')
    if (!ranked || !label || !note) return
    clearTimeout(rollover)
    if (ranked.expired) ranked.close()
    else if (Number.isFinite(ranked.resetAt))
      rollover = window.setTimeout(showStanding, ranked.resetAt - Date.now() + 1)
    label.textContent = ranked.result || label.dataset.label!
    label.closest('.lap-label')?.classList.toggle('record-badge', ranked.result === NEW_RECORD)
    const canClaim = ranked.eligible && !!ranked.clientId
    const offer = canClaim && !ranked.dismissed
    note.textContent = ranked.detail || (canClaim && !offer ? 'Saved locally' : '')
    ui.querySelector<HTMLElement>('.finish-controls')!.hidden = offer
    ui.querySelector<HTMLElement>('.claim')!.hidden = !offer
    ui.querySelector<HTMLButtonElement>('[data-do=claim]')!.hidden = !canClaim || offer
  }
  function podium(showScores = false) {
    hide()
    paused = false
    view = 'podium'
    outro = 3.4
    intro = GO
    review = undefined
    setTrack(cup.tracks[leg])
    historyRun = new Replay(track, cup[slot][leg])
    driver.car = historyRun.result
    display(results(cup, leg, slot, isBest, !!series()))
    mountNavigation(ui.firstElementChild as HTMLElement, () => {
      hover = -1
      dirty = true
    })
    showStanding()
    dirty = true
    sync()
    if (showScores) popup(scores(cup, slot), 'result')
  }
  function endwatch() {
    leg = returnLeg
    if (returnTo === 'ready') prep(cup, slot, leg)
    else podium(returnTo === 'scores')
    if (returnTo === 'timing') timing(chartStation)
  }
  function timing(station?: number) {
    if (view !== 'podium' || !historyRun) return
    const peer = cup[slot === 'a' ? 'b' : 'a'][leg]
    if (station === undefined) {
      const leader = series()
      const current = leader?.best
      const own = cup[slot][leg]
      chartLabel = 'Best'
      if (peer) {
        chartGhost = new Replay(track, peer)
        chartLabel = peer.demo ? 'CPU' : 'Rival'
      } else if (target && id(target.track.cal.data) === id(track.cal.data)) {
        chartGhost = target
        if (rankedGhost?.startsWith('@')) chartLabel = rankedGhost
      } else if (current && current.keys !== own.keys) {
        chartGhost = new Replay(track, current)
        if (leader.driver) chartLabel = leader.leader
      } else {
        const pb = best()
        chartGhost = pb && pb.keys !== own.keys ? new Replay(track, pb) : undefined
      }
    }
    ui.inert = true
    dialog = 'timing'
    releaseChart = raceData(
      overlay,
      historyRun,
      chartGhost,
      chartLabel,
      (s) => {
        chartStation = s
        const from = historyRun!.timeAt(s)
        play(true, cup[slot][leg])
        target = chartGhost
        returnTo = 'timing'
        seek(Math.max(0, from - 1050))
      },
      (s) => {
        chartStation = s
        practice = new Practice(historyRun!, s)
        startPractice()
      },
      station,
    )
  }
  function startPractice() {
    if (!practice) return
    hide()
    remap()
    restoreKeys()
    view = 'race'
    paused = false
    intro = GO
    outro = 0
    elapsed = 0
    acc = 0
    clock = performance.now()
    historyRun = undefined
    review = undefined
    watching = undefined
    hover = -1
    driver = practice.driver
    target = practice.source
    display(raceTools(touch, false))
    ui.firstElementChild!.classList.add('go')
    dirty = true
    if (manual) render()
  }
  function endPractice() {
    if (!practice) return
    practice = undefined
    target = chartGhost
    podium()
    timing(chartStation)
  }
  function retryPractice() {
    practice?.reset()
    startPractice()
  }
  function practiceEnd(p: Practice) {
    paused = true
    remap()
    const d = p.gap
    const headline = p.timedOut
      ? 'Time limit'
      : d === 0
        ? 'Dead even'
        : Math.abs(d).toLocaleString('en-US') + ' ms ' + (d > 0 ? 'slower' : 'faster')
    const trial = p.timedOut ? '—' : time(p.result!)
    const row = (name: string, t: string) => '<div><dt>' + name + '</dt><dd>' + t + '</dd></div>'
    popup(
      '<div class="overline">Practice · ' +
        p.label +
        '</div><h2>' +
        headline +
        '</h2>' +
        '<dl class="practice-splits">' +
        row('Previous run', time(p.goal)) +
        row('Attempt ' + p.attempts, trial) +
        row('Best here', p.best ? time(p.best) : '—') +
        '</dl>' +
        actions(
          btn('retryPractice', touch ? 'Retry' : 'Retry · R', 'repeat') +
            button('endPractice', 'Race data', 'speed', 'outline'),
        ),
      'practiceEnd',
      true,
    )
  }
  function decisive() {
    const change = battle(cup)
    if (!change) return
    leg = change.leg
    const pace = leg ? cup[slot][0].ms - cup[slot === 'a' ? 'b' : 'a'][0].ms : 0
    const title =
      (leg ? 'Away' : 'Home') +
      ' / ' +
      (change.corner ? 'T' + change.corner : 'Straight') +
      ' · ' +
      change.day
    play(true, cup[slot][leg], { s: change.s, offset: pace, label: 'Lead change · ' + title })
  }
  async function photoFinish() {
    await assets()
    const recorded = unpack((await (await fetch('/sundaze-race.gp')).text()).trim())
    if (!recorded.demo || recorded.b.length !== 1) throw Error('Race replay unavailable.')
    prep({ ...recorded, b: [] }, 'b', 0)
    play(false, recorded.b[0])
  }
  function finish() {
    if (friend) return
    const r = driver.save()
    historyRun = new Replay(track, r)
    cup[slot][leg] = r
    room?.finish(r)
    const ranked = series()
    if (ranked && !room && !r.demo && !watching && !practice) {
      void ranked.finish(r).then(() => {
        if (ranked === series() && cup.a[0] === r && view === 'podium') showStanding()
      })
    }
    const pb = best()
    isBest = !pb || pb.ms > r.ms
    capture('race_finished', {
      ...raceDetails(),
      lap_time_ms: r.ms,
      personal_best: isBest,
      wall_hits: driver.car.hits,
      boosts: driver.car.boosts,
    })
    if (isBest) {
      try {
        save(id(track.cal.data), pack({ ...event([track.cal.data]), a: [r] }))
      } catch {
        message('This run exceeds the local replay limit.')
      }
    }
    ui.firstElementChild?.classList.add('hide')
    remap()
  }
  function showPause() {
    popup(pause(view === 'watch', !!practice, intro < GO, target ? pref.ghost : undefined), 'pause')
  }
  function pauseRace() {
    if (friend) {
      remap()
      friend.menu()
      return
    }
    if (room) return
    if (!racing() || outro) return
    if (paused) {
      rest()
      return
    }
    paused = true
    remap()
    showPause()
  }
  const has = (code: string) => inputs.has(code) || [...touches.values()].includes(code)
  function pressed(key: string) {
    if (pad.connected)
      return key === 'A' ? pad.controls.drift : key === 'RT' ? pad.controls.gas : pad.controls.brake
    if (key === 'Shift') return has('ShiftLeft') || has('ShiftRight')
    return (
      has('Key' + key) ||
      has(key === 'W' ? 'ArrowUp' : key === 'A' ? 'ArrowLeft' : key === 'D' ? 'ArrowRight' : 'ArrowDown')
    )
  }
  function pedals() {
    const brake = has('ArrowDown') || has('KeyS') || pad.controls.brake
    const gas = ((touch || pref.gas) && !brake) || has('ArrowUp') || has('KeyW') || pad.controls.gas
    return { gas, brake }
  }
  function controls() {
    const demand = +(has('ArrowRight') || has('KeyD')) - +(has('KeyA') || has('ArrowLeft'))
    return {
      turn:
        demand || steering ? (steering = steeringStep(steering, demand, driver.car.v)) : pad.controls.turn,
      ...pedals(),
      drift: has('ShiftLeft') || has('ShiftRight') || pad.controls.drift,
      reset: inputs.delete(recovery),
    }
  }
  function controller() {
    if (view !== 'race' || outro || document.hidden || !navigator.getGamepads) return
    const wasActive = pad.active
    const sample = pad.poll()
    if (!sample) {
      if (wasActive && !room && !paused && !friend?.menuOpen) pauseRace()
      return
    }
    if (sample.pause && (!dialog || dialog === 'pause')) {
      pauseRace()
      return
    }
    if (dialog || paused || friend?.menuOpen) return
    if (sample.restart && !friend && !room && intro === GO) {
      if (practice) retryPractice()
      else play(true)
      return
    }
    if (sample.camera) {
      onboard = !onboard
      dirty = true
    }
    if (sample.controls.reset) inputs.add(recovery)
  }
  function step(input: () => Input) {
    if (friend) return
    if (intro < GO) {
      gridTime += DT
      intro = gridPhase(gridTime, gridDuration)
      if (intro === GO) ui.firstElementChild?.classList.add('go')
      return
    }
    elapsed += DT
    if (practice) {
      practice.advance(input())
      if (practice.result !== undefined || practice.timedOut) practiceEnd(practice)
      return
    }
    if (driver.car.finish) {
      outro += DT
      if (outro >= 3.29 || pref.motion) {
        outro = 3.4
        if (view === 'watch') endwatch()
        else if (room) liveResult()
        else podium()
      }
      return
    }
    if (view === 'watch') {
      watchTime = Math.min(historyRun!.result.finish, watchTime + 1000 * DT * (review?.speed ?? 1))
      driver.car = historyRun!.frame(watchTime)
      if (driver.car.finish) ui.firstElementChild?.classList.add('hide')
      return
    }
    // The first playable tick excludes countdowns, practice and recorded laps.
    if (driver.car.ticks === 0)
      capture('race_started', { ...raceDetails(), restart, ghost_visible: !!target && pref.ghost })
    driver.step(input())
    if (driver.car.finish) finish()
    else if (driver.car.ticks >= MAX_TICKS) {
      if (room) offline('Time limit reached.')
      paused = true
      popup(
        '<h2>Time limit</h2><p>Runs are capped at ten minutes. The same circuit is ready for a restart.</p>' +
          actions(btn('rematch', 'Restart') + button('home', 'Home', 'back')),
        'timeout',
        true,
      )
    }
  }
  // Visibility only affects drawing. Keep timing against the same replay,
  // and always show an opponent in a live room.
  function visibleGhost(ms: number) {
    return pref.ghost || room ? target?.frame(ms) : undefined
  }
  function render(capture = false) {
    if (studio) return
    if (view === 'home') {
      dirty = false
      return
    }
    if (!graphics) void assets()
    if (!world) return
    if (atlas) {
      atlas.draw()
      dirty = false
      return
    }
    if (intro <= 1 && !outro) prime()
    const match = friend?.sim
    world.strike = match?.strike?.audioOnly ? undefined : match?.strike
    world.traffic = match
      ? { car: match.rival, trace: match.rivalTrace, touch: match.predicted.touch }
      : undefined
    const car = match ? runOff(driver.car, elapsed) : driver.car
    if (touch && view === 'race' && intro < GO) {
      ui.firstElementChild?.classList.toggle('lights', intro >= 5)
    }
    const live = room?.opponent(car, track)
    const ghost = match
      ? { ...runOff(match.rival, elapsed), seat: match.other }
      : room && !target
        ? live?.ghost
        : visibleGhost(review ? watchTime : msAt(car))
    const mode = review?.mode ?? (onboard ? 'Onboard' : 'Chase')
    world.rearView =
      view === 'race' &&
      intro === GO &&
      !outro &&
      !practice?.countdown &&
      !capture &&
      (inReverse(car) || has('KeyB') || pad.mirror)
    if (racing() && intro === GO && !outro && mode !== 'Chase') {
      world.stage(car, intro, 0, pref.motion, ghost, historyRun?.trace ?? driver.trace)
      const shutter = viewfinder(world, car, mode, pref.motion)
      world.expose(
        car,
        ghost,
        pref.motion ? 0 : smooth(14, 55, car.v) * shutter * Math.min(review?.speed ?? 1, 1),
      )
    } else {
      // A car between the camera and the rear axle grows quickly in
      // perspective. Let it fade behind us without changing gap telemetry.
      const chase =
        !match && ghost && ghost.s < car.s
          ? { ...ghost, chaseVisibility: smooth(-4.5, -0.18, ghost.s - car.s) }
          : ghost
      const ambient = racing() && intro < GO && gridDuration ? gridTime + GO - gridDuration : undefined
      const finishing = !!outro && !capture && (view !== 'watch' || returnTo !== 'ready')
      world.frame(
        car,
        intro,
        outro,
        pref.motion,
        chase,
        historyRun?.trace ?? driver.trace,
        ambient,
        finishing,
      )
    }
    review?.update(watchTime)
    const rival = cup[slot === 'a' ? 'b' : 'a'][leg]
    const delta = target
      ? review
        ? target.gap(car, watchTime) + (review.lead?.offset ?? 0)
        : target.gap(car)
      : live?.gap
    const status: Status = {
      origin: !capture && intro < 0.5 ? origin : undefined,
      view,
      intro,
      outro,
      car,
      elapsed,
      ghost,
      live: !!room,
      gap: delta,
      ghostName: room
        ? 'Live'
        : review?.lead
          ? 'Total'
          : capture || cup.demo
            ? 'CPU'
            : rival
              ? 'Rival'
              : rankedGhost?.startsWith('@')
                ? rankedGhost
                : 'Best',
      recordTime:
        rankedGhost && view === 'race' && target && !practice && !watching && !capture
          ? target.result.finish
          : undefined,
      badge: cup.tracks.length === 2 ? (leg ? 'AWAY  /  2' : 'HOME  /  1') : trialTarget,
      history: historyRun,
      reduced: pref.motion,
      touch,
      hover,
      autogas: pref.gas,
      capture,
      gamepad: pad.connected,
      pressed,
      seekable:
        (view === 'podium' || view === 'ready') && !!(cup[slot][leg] || cup[slot === 'a' ? 'b' : 'a'][leg]),
    }
    if (match && friend) {
      status.friend = {
        seat: match.seat,
        lead: match.lead,
        gapMs: match.gapMs,
        hidden: friend.hideHud,
        warning: friend.warning,
        cover: match.cover,
        waiting: !!match.own.finish,
      }
    }
    if (practice) {
      status.practice = practice
      status.ghostName = 'Prior'
      status.gap = practice.gap
      status.badge = 'PRACTICE · 420 M'
    }
    if (world.rearView) status.mirror = mirror(world, car, ghost, pref.motion)
    hud.draw(status)
    dirty = false
  }
  function animate(now: number) {
    // A frame queued before a new course finished building can arrive
    // with an older timestamp. Do not count that setup time as driving.
    const ms = Math.max(0, now - clock)
    clock = Math.max(now, clock)
    controller()
    if (!manual) {
      if (racing() && !paused && !review?.stopped) {
        if (pref.quality === 'Auto' && intro === GO && ms > 0) {
          if (ms > (touch ? 36 : 21)) {
            slow++
            fast = 0
          } else {
            slow = Math.max(0, slow - 1)
            if (ms < 18.4) fast++
          }
          if (slow > 24 && scale > 0.56) {
            scale = Math.max(0.55, scale - 0.14)
            slow = 0
            resize()
          }
          if (fast > 690 && scale < 1) {
            scale = Math.min(1, scale + 0.08)
            fast = 0
            resize()
          }
        }
        if (room && dialog === 'waiting') {
          requestAnimationFrame(animate)
          return
        }
        if (friend) {
          const frame = friend.drive(controls)
          if (frame) {
            gridDuration = frame.duration / 1000
            gridTime = Math.max(pref.motion ? 5.5 : 0, (frame.duration + frame.ms) / 1000)
            intro = gridPhase(gridTime, gridDuration)
            if (intro === GO) ui.firstElementChild?.classList.add('go')
            elapsed = Math.max(0, frame.ms / 1000)
            driver.car = frame.sim.own
            driver.recent = frame.sim.recent
          }
          acc = 0
        } else if (room && intro < GO) {
          const remain = (room.launch - performance.now()) / 1000
          gridTime = Math.max(pref.motion ? 5.5 : 0, gridDuration - remain)
          intro = gridPhase(gridTime, gridDuration)
          if (intro === GO) ui.firstElementChild?.classList.add('go')
          acc = Math.max(0, -remain)
        } else if (room && !driver.car.finish) {
          acc = clamp((performance.now() - room.launch) / 1000 - driver.car.ticks * DT, 0, 2)
        } else acc += Math.min(0.25, ms / 1000)
        while (acc >= DT && racing() && !paused) {
          acc -= DT
          step(controls)
        }
        if (room && intro >= GO && !driver.car.finish) room.frame(driver.car)
        dirty = true
      }
      if (dirty) {
        render()
        if (friend?.running && intro < GO && !world.renderer.getContext().isContextLost()) friend.rendered()
      }
      soundFrame({
        c: driver.car,
        t: track,
        intro,
        outro,
        strike: friend?.sim?.strike,
        rubbing: friend?.sim?.rubbing,
        rival: friend?.sim?.rival,
        warmup:
          intro < GO && racing()
            ? { seconds: gridTime, throttle: view === 'race' && pedals().gas }
            : undefined,
        on: pref.sound && racing() && !paused && !review?.stopped && dialog !== 'waiting',
        music: pref.music,
      })
    }
    if (manual && (atlas || review) && dirty) render()
    if (view === 'home') animating = false
    else requestAnimationFrame(animate)
  }
  function calendarName(input: string) {
    const h = userName(input)
    if (!handleOK(h)) throw Error('Check the GitHub username and try again.')
    return h.toLowerCase()
  }
  async function lookup(name: string): Promise<Year> {
    const handle = calendarName(name)
    let res: Response
    try {
      res = await fetch('/api/calendar?user=' + encodeURIComponent(handle), {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
    } catch {
      throw Error('Cannot reach GitHub. Try again or race the demo.')
    }
    let data
    try {
      data = await res.json()
    } catch {
      throw Error('No calendar service here. Try the demo.')
    }
    if (!res.ok) throw Error(data.error || 'Could not get this calendar.')
    return year(data)
  }
  async function pair(tracks: Year[], live: boolean) {
    if (live) return createRoom(tracks)
    prep(event(tracks), 'a', 0)
  }
  async function form(event: SubmitEvent) {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    const submit = form.querySelector('button')!,
      data = new FormData(form)
    const text = submit.innerHTML
    if (submit.disabled) return
    submit.disabled = true
    submit.textContent = 'Reading year…'
    try {
      const calendars = await Promise.all([lookup(String(data.get('a'))), lookup(String(data.get('b')))])
      if (form.isConnected) await pair(calendars, data.get('mode') === 'live')
    } finally {
      submit.disabled = false
      submit.innerHTML = text
    }
  }
  function download(blob: Blob, filename: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
  function challenge() {
    if (cup.tracks.length === 1 && cup[slot][0]) return { ...event(cup.tracks), a: [cup[slot][0]] }
    return cup
  }
  function file() {
    const run = challenge()
    const name = run.tracks.length === 2 ? 'home-and-away' : fileStem(run.tracks[0])
    download(new Blob([pack(run)], { type: 'application/octet-stream' }), name + '.gp')
  }
  function share() {
    if (!historyRun) return
    const run = challenge()
    // Solo GitHub links always open the current UTC day's course.
    // Keep standalone challenges for paired tracks, imports and the demo.
    const url =
      track.cal.data.origin === 'github' && cup.tracks.length === 1
        ? urlFor('/' + track.cal.data.handle.toLowerCase())
        : urlFor('#gp=' + pack(run))
    const link = url.length <= MAX_LINK ? url : ''
    const post = caption(run)
    const socialURL = link && link.length <= 1500 ? link : urlFor()
    popup(shareSheet(!!link), 'share')
    capture('share_opened', raceDetails())
    const sheet = overlay.querySelector('article')!
    const replay = historyRun
    void mountShare(sheet, {
      link,
      post,
      socialURL,
      poster: async () => {
        await assets()
        if (!sheet.isConnected || replay !== historyRun) throw Error('Closed.')
        const ranked = series()
        const driver = ranked?.best?.keys === cup[slot][leg].keys ? ranked?.driver : undefined
        const canvas = graphic(world, replay, cup, slot, leg, driver)
        dirty = true
        const name = cup.tracks.length === 2 && leg === 1 ? 'home-and-away' : fileStem(track.cal.data)
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!blob) throw Error('Could not create the poster.')
        return new File([blob], 'git-gp-' + name + '.png', { type: 'image/png' })
      },
      save: (file) => download(file, file.name),
    })
  }
  async function copy() {
    const input = $('link') as HTMLInputElement
    input.select()
    try {
      await navigator.clipboard.writeText(input.value)
      message('Link copied')
    } catch {
      message('Use your device’s Copy command')
    }
  }
  function loadCup(c: Cup) {
    if (c.tracks.length === c.b.length) {
      cup = c
      slot = 'a'
      leg = c.tracks.length - 1
      podium()
      return
    }
    const who = c.a.length === c.tracks.length ? 'b' : 'a'
    prep(c, who, c[who].length)
  }
  function openFile(mode: 'open' | 'json' | 'pair') {
    const field = document.createElement('input')
    field.type = 'file'
    field.accept = mode === 'open' ? '.gp,text/plain,application/octet-stream' : '.json,application/json'
    field.multiple = mode === 'pair'
    field.onchange = async () => {
      try {
        const f = Array.from(field.files || [])
        if (f.length !== (mode === 'pair' ? 2 : 1))
          throw Error('Select ' + (mode === 'pair' ? 'two calendars.' : 'one file.'))
        if (f.some((v) => v.size > (mode === 'open' ? MAX_REPLAY : 262144)))
          throw Error('File too large. Replays are limited to 64 KB and calendars to 256 KB.')
        if (mode === 'open') return loadCup(unpack((await f[0].text()).trim()))
        const tracks = await Promise.all(f.map(async (item) => importYear(JSON.parse(await item.text()))))
        if (mode === 'pair') await pair(tracks, liveSelected())
        else await solo(tracks[0])
      } catch (e) {
        safe(e)
      }
    }
    field.click()
  }
  const liveSelected = () => new FormData($('duel') as HTMLFormElement).get('mode') === 'live'
  function setAudio(sound: boolean) {
    if (sound) {
      startAudio(!!friend?.running)
      if (!racing()) clickSound()
    }
    pref.sound = sound
    save('gp.sound', sound ? '1' : '0')
    const button = ui.querySelector<HTMLButtonElement>('[data-do=sound]')
    if (button) {
      button.innerHTML = icon(sound ? 'sound' : 'mute')
      button.title = sound ? 'Mute' : 'Enable sound'
      button.setAttribute('aria-label', button.title)
    }
  }
  function markNight() {
    ui.querySelector('[data-do=night]')?.setAttribute('aria-pressed', String(pref.night))
  }
  function changeLight(night: boolean) {
    pref.night = night
    if (world) world.night = night
    dirty = true
    save('gp.night', night ? '1' : '0')
    markNight()
    route(location.hash || location.pathname)
    if (!racing() && !dialog) message(night ? 'Night race on · same track, same grip' : 'Afternoon race')
  }
  function options() {
    popup(config(pref, view === 'home'), 'options')
    if (touch) {
      const gas = $('gas') as HTMLInputElement
      gas.checked = true
      gas.disabled = true
      gas.closest('label')!.title = 'Touch controls always accelerate automatically.'
    }
    for (const k of ['motion', 'gas', 'quality', 'sound', 'music', 'night'] as const) {
      const field = $(k) as HTMLInputElement
      field.onchange = () => {
        if (k === 'quality') {
          pref.quality = field.value
          save('gp.quality', field.value)
          resize()
        } else if (k === 'sound') setAudio(field.checked)
        else if (k === 'night') changeLight(field.checked)
        else {
          pref[k] = field.checked
          save('gp.' + k, field.checked ? '1' : '0')
        }
      }
    }
  }
  function map(photo = false) {
    if (friend || room || !racing() || outro) return
    if (dialog === 'map') {
      hide()
      paused = false
      restoreKeys()
      dirty = true
      clock = performance.now()
      return
    }
    paused = true
    remap()
    dialog = 'map'
    ui.inert = true
    ui.style.visibility = 'hidden'
    atlas = new AtlasView(
      overlay,
      hud,
      driver.car,
      visibleGhost(msAt(driver.car)),
      historyRun?.trace ?? driver.trace,
      () => {
        dirty = true
      },
      download,
      photo,
    )
    render()
  }
  function dropRoom() {
    room?.close()
    room = undefined
    roomCode = ''
  }
  function lobbyStatus() {
    if (!room) return
    const code = roomCode
    const waiting = room.seat === 'a'
    popup(
      '<div class="overline">Private room · Home & Away</div><h2>' +
        (liveLeg ? 'Away circuit' : waiting ? 'Invite a rival' : 'Join the grid') +
        '</h2><p>' +
        circuitName(cup.tracks[0]) +
        ' → ' +
        circuitName(cup.tracks[1]) +
        '</p>' +
        (waiting && !liveLeg && code
          ? '<label class="field"><input readonly aria-label="Room link" id="link"></label>'
          : '') +
        '<p id="presence" class="fine" role="status">Connecting…</p>' +
        actions(
          btn('ready', 'Ready', 'play') +
            (waiting && !liveLeg && code ? button('copy', 'Copy invite', 'copy', 'outline') : ''),
        ) +
        actions(button('offline', 'Switch to challenge link', 'swap') + button('home', 'Leave', 'back')),
      'room',
      true,
    )
    if ($('link')) ($('link') as HTMLInputElement).value = code
    if (!code) overlay.querySelector<HTMLButtonElement>('[data-do=ready]')!.disabled = true
  }
  function offline(why: string) {
    dropRoom()
    const mine = cup[slot]
    cup = { ...event(cup.tracks), a: [...mine] }
    slot = 'a'
    if (view === 'race' && driver.car.ticks > 0 && outro < 3.29) {
      target = undefined
      display(raceTools(touch, false))
      ui.firstElementChild?.classList.add(driver.car.finish ? 'hide' : 'go')
      sync()
    } else if (mine.length) {
      leg = mine.length - 1
      podium()
    } else prep(cup, 'a', 0)
    message(why + ' Continue as a challenge link.')
  }
  async function createRoom(y: Year[], key = '') {
    dropRoom()
    await assets()
    cup = event(y)
    liveLeg = 0
    leg = 0
    slot = 'a'
    target = undefined
    historyRun = undefined
    review = undefined
    setTrack(y[0])
    driver = new Recorder(track)
    view = 'ready'
    intro = -1
    outro = 0
    dirty = true
    display(readyPage(cup, pref.sound, leg, slot, false))
    markNight()
    const data = pack(cup)
    try {
      room = new Room(key, data, {
        seat: (id, index) => {
          slot = index
          const hash = '#room=' + id + '.' + data
          roomCode = urlFor(hash)
          route(hash)
          lobbyStatus()
        },
        status: (count, ready) => {
          if (!room || !$('presence')) return
          const waiting = room.seat === 'a' ? ready[0] : ready[1]
          const button = overlay.querySelector<HTMLButtonElement>('[data-do=ready]')
          if (button && waiting) {
            button.disabled = true
            button.textContent = 'Ready ✓'
          }
          $('presence').textContent =
            count === 1
              ? 'Waiting for another driver…'
              : ready.every(Boolean)
                ? 'Both ready. Starting…'
                : waiting
                  ? 'Waiting for your rival to ready up…'
                  : ready.some(Boolean)
                    ? 'Your rival is ready.'
                    : 'Both drivers connected.'
        },
        go: (n) => {
          if (!room || ![0, 1].includes(n)) return
          leg = liveLeg = n
          play()
        },
        finish: (n, r) => {
          if (!room || leg !== n) return
          const peer = new Replay(track, r)
          cup[slot === 'a' ? 'b' : 'a'][n] = r
          target = peer
          if (driver.car.finish && outro >= 3.29) liveResult()
        },
        lost: offline,
      })
    } catch {
      offline('Live server unavailable.')
      return
    }
    lobbyStatus()
  }
  function liveResult() {
    if (!room) return
    if (!cup[slot === 'a' ? 'b' : 'a'][leg]) {
      if (dialog !== 'waiting') {
        popup(liveResults(track.cal.data, driver.car.finish), 'waiting', true)
      }
      return
    }
    if (leg === 1) {
      room.close()
      room = undefined
      roomCode = ''
      podium()
    } else {
      podium()
      popup(
        liveResults(track.cal.data, driver.car.finish, cup[slot === 'a' ? 'b' : 'a'][leg].ms),
        'intermission',
        true,
      )
    }
  }

  function highlights() {
    const rival = cup[slot === 'a' ? 'b' : 'a'][leg]
    const mine = cup[slot][leg]
    return {
      ...event([track.cal.data]),
      a: [rival || mine],
      b: rival ? [mine] : [],
      demo: (rival || mine).demo,
    }
  }
  async function showReel(film: Cup, external = false, showcase = false) {
    if (film.tracks.length !== 1 || !film.a[0]) throw Error('This film has no completed race.')
    const [module] = await Promise.all([import('./studio.ts'), assets()])
    if (external) {
      const hero = film.b[0] || film.a[0]
      const c = { ...event(film.tracks), a: [hero], demo: hero.demo }
      prep(c, 'b', 0)
      try {
        const label = showcase ? '?reel=1' : '#reel=' + pack(film)
        if (label.length < MAX_LINK) route(label)
      } catch {}
    }
    if (racing() || room || studio) return
    if (id(track.cal.data) !== id(film.tracks[0])) return
    dialog = 'studio'
    ui.inert = true
    studio = module.openStudio(
      overlay,
      world,
      film,
      (race) => {
        hide()
        dirty = true
        if (race) play()
        else sync()
      },
      external,
      pref.motion,
    )
  }
  // A driver may leave a challenge while the car is still downloading.
  async function carOnPage() {
    const page = ui.firstElementChild,
      panel = overlay.firstElementChild
    await assets()
    return page === ui.firstElementChild && panel === overlay.firstElementChild
  }
  const needsCar = new Set([
    'start',
    'watch',
    'watchOther',
    'rematch',
    'again',
    'next',
    'decisive',
    'timing',
    'reel',
    'film',
  ])
  async function action(a: string) {
    if (friend) {
      if (a === 'pause') pauseRace()
      return
    }
    if (!readyToPrime && needsCar.has(a) && !(await carOnPage())) return
    switch (a) {
      case 'home':
        home()
        break
      case 'ready':
        room?.ready(liveLeg)
        break
      case 'liveNext':
        liveLeg = 1
        lobbyStatus()
        room?.ready(liveLeg)
        break
      case 'offline':
        offline('Left live room.')
        break
      case 'leave':
        offline('Left live room.')
        break
      case 'claim':
      case 'decline': {
        const ranked = series()
        if (ranked) {
          ranked.dismissed = a === 'decline'
          showStanding()
          ui.querySelector<HTMLButtonElement>('.finish-controls:not([hidden]) button')?.focus({
            preventScroll: true,
          })
        }
        break
      }
      case 'signIn': {
        const ranked = series()
        if (!ranked?.eligible || !ranked.clientId || view !== 'podium') break
        if (ranked.expired) return showStanding()
        const page = ui.firstElementChild
        const href = await signIn(ranked.clientId, cup, pref.night, isBest)
        if (ui.firstElementChild === page && !ranked.dismissed) {
          capture('record_claim_started', { lap_time_ms: cup.a[0].ms })
          location.assign(href)
        }
        break
      }
      case 'cup':
        popup(cupPage(), 'cup')
        break
      case 'demoCup':
        await pair([demo(), demo(1)], liveSelected())
        break
      case 'guide':
        popup(guide(touch), 'guide')
        break
      case 'raceMenu':
        popup(raceMenu(view === 'watch', !!practice, onboard), 'tools')
        break
      case 'options':
        options()
        break
      case 'sound':
        setAudio(!pref.sound)
        break
      case 'night':
        changeLight(!pref.night)
        break
      case 'close':
        rest()
        break
      case 'resume':
        paused = false
        hide()
        remap()
        restoreKeys()
        dirty = true
        clock = performance.now()
        if (manual) render()
        break
      case 'map':
        map()
        break
      case 'mapSwitch':
        if (atlas) {
          atlas.photo = !atlas.photo
          atlas.mount()
          dirty = true
        }
        break
      case 'mapReset':
        atlas?.jump('reset')
        break
      case 'mapPlus':
        atlas?.adjust(1)
        break
      case 'mapMinus':
        atlas?.adjust(-1)
        break
      case 'mapSave':
        await atlas?.snapshot()
        message('Shot saved.')
        break
      case 'pause':
        pauseRace()
        break
      case 'ghost':
        pref.ghost = !pref.ghost
        save('gp.ghost', pref.ghost ? '1' : '0')
        overlay.querySelector('[data-do=ghost]')?.setAttribute('aria-checked', String(pref.ghost))
        dirty = true
        break
      case 'recover':
        paused = false
        hide()
        restoreKeys()
        inputs.add(recovery)
        break
      case 'next':
        leg = 1
        play()
        break
      case 'view':
        onboard = !onboard
        await action('resume')
        break
      case 'decisive':
        decisive()
        break
      case 'again':
        cup = { ...event(cup.tracks), a: slot === 'a' ? cup.b : cup.a }
        slot = 'b'
        leg = 0
        play()
        break
      case 'scores':
        popup(scores(cup, slot), 'result')
        break
      case 'rematch':
        if (practice) retryPractice()
        else if (racing() && intro < GO) rest()
        else play(true, view === 'watch' ? watching : undefined, review?.lead)
        break
      case 'retryPractice':
        retryPractice()
        break
      case 'endPractice':
        endPractice()
        break
      case 'start':
        play()
        break
      case 'watch':
        play(false, cup[slot][leg])
        break
      case 'film':
        await photoFinish()
        break
      case 'challenge':
        loadCup(unpack((await (await fetch('/sundaze.gp')).text()).trim()))
        break
      case 'watchOther':
        play(false, cup[slot === 'b' ? 'a' : 'b'][leg])
        break
      case 'endwatch':
        endwatch()
        break
      case 'copy':
        await copy()
        break
      case 'share':
        share()
        break
      case 'file':
        file()
        break
      case 'open':
        openFile('open')
        break
      case 'import':
        popup(
          '<h2>Import a year</h2><p>Choose a JSON file with a handle, start date and 365 daily counts. The file stays in this browser.</p><p class="fine"><a href="/sundaze.json" download="git-gp-calendar.json">Download an example calendar</a></p>' +
            btn('select', 'Choose JSON', 'up'),
          'import',
        )
        break
      case 'select':
        openFile('json')
        break
      case 'pairImport':
        openFile('pair')
        break
      case 'timing':
        timing()
        break
      case 'reel':
        await showReel(highlights())
        break
    }
  }
  async function onClick(e: MouseEvent) {
    if (pref.sound) startAudio()
    const el = e.target as Element,
      b = el.closest('button[data-do]') as HTMLButtonElement
    if (b) {
      action(b.dataset.do!).catch(safe)
      return
    }
    // An overlay control can replace its own DOM on pointer release.
    // The same click must not activate the map or a date underneath it.
    if (el.closest('.transport,.timing,.studio,.map-layout')) return
    if (view !== 'home' && hud && !dialog && !racing() && !el.closest('input,form,button,a')) {
      const index = hud.hit(e.clientX, e.clientY)
      if (index >= 0 && index < 365) {
        const run = cup[slot][leg] || cup[slot === 'a' ? 'b' : 'a'][leg]
        if (run) {
          if (!readyToPrime && !(await carOnPage())) return
          play(true, run)
          seek(historyRun!.timeAt(track.dayS(index)))
          review?.stop(true)
        } else {
          hover = index
          dirty = true
          setTimeout(() => {
            if (hover === index) {
              hover = -1
              dirty = true
            }
          }, 2250)
        }
        return
      }
    }
    if (el.classList.contains('veil') && dialog !== 'timeout') rest()
    if (!dialog && racing() && intro === GO) {
      const [x, y, w, h] = hud.mapBox
      if (e.clientX > x && e.clientX < x + w && e.clientY > y && e.clientY < y + h) map()
    }
  }
  document.addEventListener('submit', (e) => form(e).catch(safe))
  document.addEventListener('click', (e) => onClick(e).catch(safe))
  document.addEventListener('change', (e) => {
    if ((e.target as HTMLInputElement).name === 'mode')
      $('rule').textContent = liveSelected()
        ? 'Invite a second browser and start both races together.'
        : 'Drive both legs, then send your replays to a friend.'
  })
  function markPads() {
    const held = new Set(touches.values())
    ui.querySelectorAll<HTMLElement>('.pads [data-key]').forEach((b) =>
      b.classList.toggle('held', held.has(b.dataset.key!)),
    )
  }
  addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      // Keep pointer capture when a thumb slides across the small gap. A
      // left thumb can steer either way while the right rolls off the brake
      // onto drift, with no accidental hand-off between the two pairs.
      const pair = (e.target as Element).closest('[data-key]')?.parentElement
      const next = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-key]')
      if (next && next.parentElement === pair && next.dataset.key !== touches.get(e.pointerId)) {
        touches.set(e.pointerId, next.dataset.key!)
        markPads()
      }
      return
    }
    if (
      view !== 'home' &&
      hud &&
      !racing() &&
      !dialog &&
      e.pointerType === 'mouse' &&
      !(e.target as Element).closest('.navigation')
    ) {
      const n = hud.hit(e.clientX, e.clientY)
      document.body.style.cursor = n >= 0 && n < 365 ? 'pointer' : ''
      if (n !== hover) {
        hover = n
        dirty = true
      }
    }
  })
  addEventListener('pointerdown', (e) => {
    const node = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (node) {
      node.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, node.dataset.key!)
      markPads()
      e.preventDefault()
    } else if (view === 'race' && hud.turnBox && !dialog && intro === GO && !outro) {
      const [x, y, w, h] = hud.turnBox
      if (e.clientX >= x && e.clientX <= x + w && e.clientY >= y && e.clientY <= y + h) {
        ;(e.target as Element).setPointerCapture(e.pointerId)
        touches.set(e.pointerId, 'KeyB')
        e.preventDefault()
      }
    }
  })
  function release(e: PointerEvent) {
    if (touches.delete(e.pointerId)) markPads()
  }
  addEventListener('pointerup', release)
  addEventListener('pointercancel', release)
  addEventListener('lostpointercapture', release)
  addEventListener('keydown', (e) => {
    if (document.querySelector('.gp-room[open]')) return
    if (studio) {
      if (!e.metaKey && !e.altKey && !e.ctrlKey) studio.key(e.code)
      return
    }
    if (pref.sound) startAudio()
    if (e.key === 'Escape') {
      // Suppress the native cancel for the very key that opens the
      // private menu. Let the dialog handle subsequent Escape presses.
      if (friend) {
        e.preventDefault()
        if (e.repeat) return
      }
      if (dialog !== 'timeout') {
        if (dialog) rest()
        else pauseRace()
      }
      return
    }
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (dialog === 'practiceEnd') {
      if (e.code === 'KeyR' && !e.repeat) retryPractice()
      return
    }
    if (
      review &&
      !dialog &&
      !outro &&
      intro === GO &&
      (!e.repeat || ['ArrowLeft', 'ArrowRight', 'Comma', 'Period'].includes(e.code)) &&
      review.key(e.code)
    ) {
      e.preventDefault()
      return
    }
    if (dialog === 'pause' && e.code === 'KeyP' && !e.repeat) {
      rest()
      return
    }
    if (e.code === 'KeyF' && racing() && (!dialog || dialog === 'pause') && !e.repeat) {
      map(true)
      return
    }
    if (atlas) atlas.key(e.code)
    if (e.code === 'KeyM' && racing() && (!dialog || dialog === 'map' || dialog === 'pause') && !e.repeat) {
      map()
      return
    }
    if (dialog || e.target instanceof HTMLInputElement || e.target instanceof HTMLAnchorElement) return
    if (view === 'home') return
    if (e.code === 'KeyN' && !e.repeat) {
      changeLight(!pref.night)
      return
    }
    if (!racing()) {
      if (ui.querySelector('.claim:not([hidden]), [aria-expanded=true]')) return
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !e.repeat)
        action(
          view === 'ready' ? 'start' : ui.querySelector('[data-do=again]') ? 'again' : 'rematch',
        ).catch(safe)
      return
    }
    if (e.repeat) return
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault()
    if (e.code === 'KeyP') pauseRace()
    else if (e.code === 'KeyH' && friend?.running) friend.hideHud = !friend.hideHud
    else if (e.code === 'KeyV' && !review) {
      onboard = !onboard
      dirty = true
    } else if (e.code === 'KeyR' && !room && intro === GO) action('rematch').catch(safe)
    else if (e.code === 'Enter' && outro && !room) outro = 3.4
    else if (physical.has(e.code)) inputs.add(e.code)
  })
  addEventListener('keyup', (e) => inputs.delete(e.code))
  addEventListener('blur', () => {
    remap()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && friend) remap()
    else if (document.hidden && racing() && !paused && !manual) pauseRace()
  })
  screen.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    if (racing() && !paused) pauseRace()
    message('Graphics paused. Waiting for the GPU to reconnect.')
  })
  screen.addEventListener('webglcontextrestored', () => {
    resize()
    dirty = true
  })
  async function boot(login?: URLSearchParams) {
    practice = undefined
    const hash = location.hash,
      example = new URLSearchParams(location.search).has('example')
    dropRoom()
    toast.replaceChildren()
    if (studio) hide()
    try {
      if (login) {
        const saved = resumeClaim(login)
        cup = saved.cup
        isBest = saved.personal
        pref.night = saved.night
        if (world) world.night = pref.night
        slot = 'a'
        leg = 0
        // Only the server knows whether this OAuth return made the cutoff.
        const ranked = new Championship(cup.tracks[0], { clientId: saved.clientId, resetAt: Infinity })
        ranked.restore(cup)
        league = ranked
        const submitting = ranked.finish(cup.a[0], saved.proof)
        if (!saved.proof) ranked.dismissed = true
        podium()
        await submitting
        if (series() === ranked && view === 'podium') {
          showStanding()
          if (!saved.proof) message('Your time was not published.')
        }
      } else if (hash.startsWith('#world=')) {
        const result = await championship(calendarName(hash.slice(7)), lookup)
        if (location.hash === hash) await solo(result.cup.tracks[0], result)
      } else if (hash.startsWith('#gp=')) loadCup(unpack(hash.slice(4)))
      else if (hash.startsWith('#reel=')) await showReel(unpack(hash.slice(6)), true)
      else if (hash.startsWith('#room=')) {
        const address = hash.slice(6),
          key = address.slice(0, 36)
        const data = unpack(address.slice(37))
        if (!/^[a-f0-9]{36}$/.test(key) || data.tracks.length !== 2 || data.a.length || data.b.length)
          throw Error('Invalid invite.')
        await createRoom(data.tracks, key)
      } else if (/^#(grid|run|finish|record)=[ab][01]\./.test(hash)) {
        const [type, value] = hash.slice(1).split('=')
        const c = unpack(value.slice(3)),
          who = value[0] as 'a' | 'b',
          n = Number(value[1])
        if (!c.tracks[n] || n > c[who].length || (who === 'b' && c.a.length !== c.tracks.length))
          throw Error('Invalid progress.')
        if ((type === 'finish' || type === 'record') && c[who][n]) {
          // Restore an official result only after the server has confirmed
          // this exact road. Restoring a URL never submits its recording.
          if (
            type === 'record' &&
            who === 'a' &&
            n === 0 &&
            c.tracks.length === 1 &&
            c.tracks[0].origin === 'github' &&
            !c.demo &&
            !c.a[0].demo &&
            !c.b.length
          ) {
            const restored = await championship(c.tracks[0].handle, lookup).catch(() => undefined)
            if (location.hash !== hash) return
            if (restored && sameYear(c.tracks[0], restored.cup.tracks[0])) {
              restored.restore(c)
              league = restored
            } else if (restored) {
              // A saved finish is still playable after rollover. The next
              // ranked attempt belongs to the current profile, not this URL.
              league = new Championship(c.tracks[0])
              league.restore(c)
              league.close()
            }
          }
          cup = c
          leg = n
          slot = who
          podium()
        } else prep(c, who, n)
      } else if (new URLSearchParams(location.search).has('reel'))
        await showReel(unpack((await (await fetch('/sundaze-race.gp')).text()).trim()), true, true)
      else if (new URLSearchParams(location.search).has('film')) await photoFinish()
      else if (example) await action('challenge')
      else home()
    } catch (e) {
      if (overlay.querySelector('[data-do=retry]')) return
      home()
      safe(e)
    }
  }
  if (import.meta.env.DEV)
    Object.assign(window, {
      gp: {
        selectDemo(n: number) {
          example = n
          home()
        },
        get standing() {
          return {
            record: series()?.best?.ms,
            driver: series()?.driver,
            ghost: rankedGhost,
            time: target?.result.finish,
            status: series()?.result || series()?.detail,
            start: series()?.cup.tracks[0].start,
          }
        },
        get practice() {
          return practice
        },
        get friend() {
          return friend
        },
        get room() {
          return room
        },
        get dialog() {
          return dialog
        },
        get world() {
          void assets()
          return world
        },
        get car() {
          return driver.car
        },
        get track() {
          return track
        },
        get view() {
          return view
        },
        get cup() {
          return cup
        },
        get leg() {
          return leg
        },
        get slot() {
          return slot
        },
        get paused() {
          return paused
        },
        get intro() {
          return intro
        },
        get gridTicks() {
          return intro === GO ? 0 : Math.ceil((gridDuration - gridTime - 1e-7) / DT)
        },
        get scale() {
          return scale
        },
        get assets() {
          return assets()
        },
        freeze() {
          manual = true
        },
        resume() {
          manual = false
          clock = performance.now()
        },
        advance(n: number, style: number | null = 0) {
          manual = true
          for (let i = 0; i < n && racing() && !paused && !review?.stopped; i++)
            step(style === null ? controls : () => pilot(driver.car, track, style))
          if (room && !driver.car.finish) room.frame(driver.car)
          render()
          return view
        },
        scene(t: number) {
          manual = true
          if (t < 0) {
            home()
            manual = true
          } else {
            display('')
            view = 'race'
            intro = Math.min(GO, t)
            if (t < GO + driver.car.ticks * DT) driver = new Recorder(track)
            while (!driver.car.finish && driver.car.ticks * DT < t - GO)
              driver.step(pilot(driver.car, track))
            outro = driver.car.finish ? Math.max(0, t - GO - driver.car.ticks * DT) : 0
            if (driver.car.finish && !historyRun) historyRun = new Replay(track, driver.save())
          }
          render()
          return { s: driver.car.s, time: driver.car.finish }
        },
      },
    })
  async function fromHome(command: string, current: () => boolean, name?: string) {
    if (view !== 'home' || dialog || ui.inert) return
    if (pref.sound) startAudio()
    if (command !== 'example' && command !== 'profile') return action(command)
    const [entry] = await Promise.all([name ? championship(name, lookup) : undefined, assets()])
    if (!current() || dialog || view !== 'home' || ui.inert) return
    await solo(entry?.cup.tracks[0] ?? cup.tracks[0], entry)
  }
  // A private finish never goes through the solo tape, record or URL
  // machinery. The Recorder is just a holder for rendering and skid history.
  function connect(panel: Garage) {
    if (friend || !panel.active || view !== 'home') return
    if (pref.sound) startAudio()
    const current = () => panel.active && friend?.panel === panel
    friend = new Friend(panel, {
      async prepare(t, seat) {
        if (!check(t).valid) throw Error('Course unavailable')
        setTrack(t.cal.data)
        await assets()
        if (!current()) return
        if (document.hidden)
          await new Promise<void>((resolve) =>
            document.addEventListener('visibilitychange', () => resolve(), { once: true }),
          )
        if (!current()) return
        prime()
        const { cars } = grid()
        const other = seat === 0 ? 1 : 0
        const rival = { ...cars[other], seat: other as 0 | 1 }
        // Exercise the driving shader variants, including tyre spray, marks
        // and exhaust, while the lobby is covering the canvas. This visual
        // sample never reaches the simulation or a displayed starting grid.
        world.strike = world.traffic = undefined
        if (!pref.motion) {
          const launch = { ...cars[seat], v: 8, accel: 17, boost: 1 }
          world.traffic = { car: launch, trace: () => launch }
          world.frame(launch, GO, 0, false, rival, () => launch)
          primeCanvas()
          world.traffic = undefined
        }
        world.frame(cars[seat], 6.9, 0, pref.motion, rival)
        if (pref.motion) primeCanvas()
        mirror(world, cars[seat], rival, true)
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        )
      },
      begin() {
        if (!current()) return
        hide()
        dropRoom()
        remap()
        restoreKeys()
        practice = league = rankedGhost = review = historyRun = target = watching = trialTarget = undefined
        slot = 'a'
        leg = 0
        cup = event([track.cal.data])
        driver = new Recorder(track)
        intro = gridTime = outro = elapsed = acc = 0
        origin = undefined
        view = 'race'
        isBest = manual = paused = false
        dirty = true
        clock = performance.now()
        display(raceTools(touch, false, 'friend'))
      },
      stop() {
        remap()
        if (view === 'race') {
          paused = true
          ui.firstElementChild?.classList.add('hide')
        }
      },
      exit() {
        friend = undefined
        if (world) world.strike = world.traffic = undefined
        // Garage manages history. Back or another invite may already have a new destination.
        if (view !== 'home') home(false)
        else {
          setTrack(cup.tracks[0])
          remap()
        }
      },
      sound: () => pref.sound,
      toggle: () => setAudio(!pref.sound),
      camera: () => {
        onboard = !onboard
      },
      resume: restoreKeys,
      recover: () => {
        if (intro === GO && !driver.car.finish) inputs.add(recovery)
      },
    })
  }
  return { boot, fromHome, connect }
}
