import { type Year, year } from './calendar.ts'
import { capture, type FriendRound } from './analytics.ts'
import { course, type Course } from './course.ts'
import { idle, time, type Input } from './drive.ts'
import { type Seat } from './contact.ts'
import { icon } from './shell.ts'
import { Garage, driverBadge, pitButton } from './garage.ts'
import { Prediction, RaceClock } from './prediction.ts'
import {
  PROTOCOL,
  CHECK_LIGHTS,
  COMMIT_START,
  TICK_MS,
  LAST_CAR,
  RACE_LIMIT,
  raceYear,
  signature,
  packedFinish,
  unpackCar,
  REJOIN,
  type WireMessage,
  type Welcome,
  type Status,
  type Outcome,
} from './race.ts'
import { socketURL, ExpiredRoom } from './socket.ts'

type Hooks = {
  prepare: (track: Course, seat: Seat) => Promise<void>
  begin: () => void
  stop: () => void
  exit: () => void
  resume: () => void
  recover: () => void
  sound: () => boolean
  toggle: () => void
  camera: () => void
}
const errors: Record<string, [string, string]> = {
  expired: ['Invite expired', 'Ask your friend for a fresh link.'],
  version: ['Different game versions', 'Reload the original invite to get the same build.'],
  busy: ['All rooms are busy', 'Try creating a race again in a minute.'],
  replaced: ['Race opened elsewhere', 'Your car is now in another tab.'],
  seat: ['Seat unavailable', 'Open the original invite in the browser you used to join.'],
  full: ['This race is full', 'Both cars have a driver. Start a new race to invite someone else.'],
  left: ['Your friend left', 'This race has ended. You can start another one from home.'],
  calendar: ['Track unavailable', 'Check the GitHub username, or try the demo track.'],
  connection: ['Room unavailable', 'Check your connection and try the link again.'],
  bad: ['Race interrupted', 'Reload the original invite to try again.'],
  graphics: ['Couldn’t prepare the car', 'Use a browser with WebGL 2 and try again.'],
}

export class Friend {
  panel: Garage
  private hooks: Hooks
  socket?: WebSocket
  clock = new RaceClock()
  sim?: Prediction
  state?: Status
  private course?: Course
  private ticket?: Welcome
  private synced = false
  private loaded = false
  private sleeping = false
  private retryAt = 0
  private helloAt = 0
  private heard = 0
  private weakUntil = 0
  private pingAt = 0
  private ended = false
  private sequence = 0
  private timer = 0
  private sentReady = -1
  private redSeen = -1
  private retryTimer = 0
  private connected = false
  private statusRound = -1
  private done = -1
  private endpoint = ''
  running = false
  menuOpen = false
  hideHud = false
  disconnected = false
  private abort = new AbortController()

  constructor(panel: Garage, hooks: Hooks) {
    this.panel = panel
    this.hooks = hooks
    panel.action = (a) => this.action(a)
    panel.cleanup = () => {
      this.close()
      hooks.exit()
    }
    document.addEventListener('visibilitychange', this.visibility, { signal: this.abort.signal })
    this.timer = window.setInterval(() => this.heartbeat(), 90)
    void this.open()
  }
  private send(m: object) {
    const socket = this.socket
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m))
  }
  private close() {
    if (this.ended) return
    this.ended = true
    this.abort.abort()
    clearInterval(this.timer)
    clearTimeout(this.retryTimer)
    this.send({ t: 'leave' })
    this.socket?.close()
    this.socket = undefined
    this.running = false
  }
  private fail(id: string, detail?: string) {
    if (this.ended) return
    if (!this.panel.ticket) {
      capture('multiplayer_room_failed', {
        race_mode: 'multiplayer',
        player_role: this.panel.id ? 'guest' : 'host',
        failure_reason:
          id === 'expired' || id === 'full' || id === 'calendar' || id === 'version' || id === 'busy'
            ? id
            : 'connection',
      })
    }
    this.close()
    this.hooks.stop()
    if (this.state?.outcome && (id === 'left' || id === 'expired' || id === 'connection')) {
      // The times are final. Closing the room only withdraws the rematch.
      const button = this.panel.button('again')
      if (button) {
        if (button === document.activeElement) this.panel.button('exit')?.focus()
        button.remove()
      }
      this.panel.note(
        id === 'expired'
          ? 'Room expired. Start a new race from home.'
          : id === 'connection'
            ? 'Connection lost. This race is over.'
            : this.state.outcome.why === 'left'
              ? ''
              : 'Your friend left the race.',
      )
      return
    }
    const [title, text] = errors[id] ?? errors.connection
    this.panel.error(title, detail || text)
  }
  private async year() {
    if (!this.panel.name || this.panel.id) return null
    const response = await fetch('/api/calendar', {
      method: 'POST',
      headers: { 'x-gp-calendar': this.panel.name },
      cache: 'no-store',
      signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(16000)]),
    })
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Could not load the calendar.')
    return year(data)
  }
  private async open() {
    const panel = this.panel
    let date: Year | null = null
    if (!panel.id) {
      try {
        date = await this.year()
      } catch (e) {
        this.fail('calendar', e instanceof Error ? e.message : undefined)
        return
      }
      if (this.ended) return
      panel.note('Creating room…')
    }
    try {
      if (!this.endpoint) this.endpoint = await socketURL('/api/race', panel.id)
      if (this.ended) return
      const s = (this.socket = new WebSocket(this.endpoint))
      this.helloAt = this.heard = performance.now()
      s.onopen = () => {
        if (this.ended || this.socket !== s) return s.close()
        this.send(
          panel.id
            ? { t: 'join', v: PROTOCOL, id: panel.id, ticket: panel.ticket }
            : { t: 'create', v: PROTOCOL, date },
        )
      }
      s.onmessage = (e) => {
        if (this.ended || this.socket !== s) return
        try {
          this.heard = performance.now()
          this.receive(JSON.parse(e.data))
        } catch {
          this.fail('bad')
        }
      }
      s.onclose = () => {
        if (this.socket === s) this.reconnect()
      }
      s.onerror = () => s.close()
    } catch (e) {
      if (e instanceof ExpiredRoom) return this.fail('expired')
      this.reconnect()
    }
  }
  private reconnect() {
    if (this.ended) return
    this.socket = undefined
    this.connected = false
    this.disconnected = true
    if (this.running) this.sim?.loseControl()
    clearTimeout(this.retryTimer)
    if (document.hidden && this.state?.phase === 'lobby' && this.panel.seat === 0) {
      this.sleeping = true
      return
    }
    const now = performance.now()
    if (!this.retryAt) this.retryAt = now
    if (!this.panel.ticket || now - this.retryAt >= REJOIN) return this.fail('connection')
    const start = this.panel.button('again') ?? this.panel.button('ready')
    if (start) start.disabled = true
    this.panel.note('Reconnecting…')
    this.retryTimer = window.setTimeout(() => void this.open(), now - this.retryAt < 2000 ? 300 : 1000)
  }
  private heartbeat() {
    const now = performance.now()
    const socket = this.socket
    if (!socket) return
    if (now - this.heard > 4500) {
      socket.close()
      this.reconnect()
      return
    }
    if (this.connected && now - this.pingAt > (now - this.helloAt < 1000 ? 65 : 920)) {
      this.pingAt = now
      this.send({ t: 'ping', stamp: now })
    }
  }
  private assign(m: Welcome) {
    const t = this.course ?? course(raceYear(m.date))
    if (m.tag !== signature(t)) return this.fail('version')
    if (!this.panel.ticket) {
      capture(m.seat === 0 ? 'multiplayer_room_created' : 'multiplayer_joined', {
        race_mode: 'multiplayer',
        player_role: m.seat === 0 ? 'host' : 'guest',
        track_type: t.cal.data.origin,
      })
    }
    this.ticket = m
    this.sequence = m.seq
    this.connected = true
    this.retryAt = this.pingAt = 0
    this.synced = false
    this.sentReady = -1
    if (this.running && this.sim?.round === m.r && this.sim.coasting) {
      this.sim.resume(m.seq)
      this.sequence = 0
    } else {
      this.disconnected = false
      this.clock.reset(m.now, performance.now())
      this.state = undefined
      this.sim = undefined
    }
    this.panel.assigned(m.id, m.ticket, m.seat, m.date ? '@' + m.date.handle : 'Demo track')
    this.heartbeat()
    if (!this.course) {
      this.course = t
      this.hooks.prepare(t, m.seat).then(
        () => {
          if (this.ended) return
          // Compiling shaders can block the first echoes for a second
          // on a phone. Measure the start offset and connection quality
          // from fresh round trips after both graphics passes have drawn.
          this.loaded = true
          this.synced = false
          this.helloAt = performance.now()
          this.clock.measureFrom(this.helloAt)
          this.pingAt = 0
          this.heartbeat()
        },
        () => this.fail('graphics'),
      )
    }
  }
  private prepare() {
    if (!this.ticket || !this.connected || !this.synced || !this.loaded || document.hidden || this.ended)
      return
    const r = this.state?.r ?? this.ticket.r
    if (this.sentReady === r) return
    this.sentReady = r
    this.send({ t: 'prepared', r, tag: this.ticket.tag })
    if (this.ticket.seat === 1) this.send({ t: 'ready', r, tag: this.ticket.tag })
  }
  private visibility = () => {
    if (!document.hidden) {
      if (this.sleeping) {
        this.sleeping = false
        this.retryAt = 0
        return this.reconnect()
      }
      this.prepare()
      this.heartbeat()
    } else if (this.state) {
      this.sentReady = -1
      this.send({ t: 'wait', r: this.state.r })
    }
  }
  private details(state: Status): FriendRound {
    return {
      race_mode: 'multiplayer',
      player_role: this.panel.seat === 0 ? 'host' : 'guest',
      track_type: this.course!.cal.data.origin,
      round_type: state.rematch ? 'rematch' : 'first',
    }
  }
  private receive(m: WireMessage) {
    switch (m.t) {
      case 'seat':
        return this.assign(m)
      case 'error':
        return this.fail(m.why)
      case 'pong':
        this.clock.pong(m.stamp, performance.now(), m.now)
        if (!this.synced && this.clock.synchronized) {
          this.synced = true
          this.prepare()
          this.update()
        }
        return
      case 'status':
        if (m.r < (this.state?.r ?? 0) || !this.course) return
        // Count confirmed transitions, never an initial snapshot on reload.
        if (this.state?.phase === 'grid' && m.phase === 'race')
          capture('race_started', { ...this.details(m), restart: false, ghost_visible: false })
        if (this.state?.phase === 'race' && m.outcome && this.panel.seat === 0)
          capture('multiplayer_round_ended', { ...this.details(m), end_reason: m.outcome.why })
        if (!this.sim || this.sim.round !== m.r) {
          this.sim = new Prediction(this.course, this.panel.seat, m.r, this.sequence)
          this.sequence = 0
        }
        this.state = m
        this.prepare()
        this.update()
        return
      case 'input':
        return this.sim?.receive(m)
      case 'frame': {
        if (!this.sim || !this.state) return
        const previous = this.sim.base
        this.sim.receive(m)
        if (this.sim.base !== m) return
        if (!this.sim.coasting) this.disconnected = false
        // The first finisher can leave before the other driver crosses.
        // Record each driver's official crossing, never a predicted time.
        const seat = this.panel.seat
        if (previous && packedFinish(m.cars[seat]) && !packedFinish(previous.cars[seat])) {
          const car = unpackCar(m.cars[seat])
          capture('race_finished', {
            ...this.details(this.state),
            lap_time_ms: car.finish,
            personal_best: false,
            wall_hits: car.hits,
            boosts: car.boosts,
          })
        }
      }
    }
  }
  private update() {
    const s = this.state
    if (!s || this.ended) return
    if (s.phase === 'lobby') {
      if (this.running) this.hooks.stop()
      this.running = false
      this.menuOpen = false
      this.panel.lobby(s)
      this.speaker()
    } else if (s.phase === 'result' && s.outcome) {
      if (this.done !== s.r) {
        this.running = false
        this.menuOpen = false
        this.done = s.r
        this.hooks.stop()
        this.results(s.outcome)
      }
      const ready = s.again[this.panel.seat],
        other = s.again[this.panel.seat === 0 ? 1 : 0]
      const again = this.panel.button('again')
      const prepared = s.prepared[this.panel.seat] && this.connected && this.synced
      if (again) again.disabled = ready || !prepared
      this.panel.note(
        !this.connected
          ? 'Reconnecting…'
          : !prepared
            ? 'Preparing your car…'
            : !s.connected[1 - this.panel.seat]
              ? 'Friend reconnecting…'
              : ready
                ? 'Waiting for your friend…'
                : other
                  ? 'Your friend wants a rematch.'
                  : '',
      )
    } else if (this.synced && this.loaded && this.sim && s.r !== this.statusRound) {
      this.statusRound = s.r
      this.running = true
      this.menuOpen = false
      this.panel.hide()
      this.hooks.begin()
    }
  }
  get warning() {
    if (this.disconnected || performance.now() - this.heard > 1200) return 'Reconnecting…'
    const rivalFinished = this.sim?.rival.finish
    if (!rivalFinished && this.state?.connected.some((v) => !v)) return 'Friend reconnecting…'
    // Between the lights there are only heartbeat messages, up to one second apart.
    if (this.state?.phase !== 'race') return ''
    if (this.sim && !this.sim.own.finish) {
      const ticks =
        Math.min(RACE_LIMIT, rivalFinished ? Math.ceil(rivalFinished / TICK_MS) + LAST_CAR : Infinity) -
        this.sim.predicted.tick
      const left = Math.ceil((ticks * TICK_MS) / 1000)
      if (left > 0 && left <= 10) return left + ' s to finish'
    }
    if (performance.now() < this.weakUntil) return 'Weak connection'
    return ''
  }
  drive(input: () => Input) {
    const now = performance.now()
    const s = this.state,
      sim = this.sim
    if (!this.running || !s || !sim) return
    const time = this.clock.time(now) - s.launch
    // Keep all five lamps on if the confirmation is still in flight.
    const ms = s.phase === 'grid' && !s.armed ? Math.min(-1, time) : time
    // A jammed queue can hide several commands in a row without moving
    // the smoothed ping. Hold the message long enough to be readable.
    if (
      s.phase === 'race' &&
      (this.clock.rtt > 205 ||
        this.clock.jitter > 70 ||
        now - this.heard > 235 ||
        ms - (sim.base?.tick ?? 0) * TICK_MS > 335)
    )
      this.weakUntil = now + 1200
    sim.drive(ms, this.menuOpen || document.hidden ? idle : input, this.clock.jitter)
    if (!this.disconnected && (this.socket?.bufferedAmount ?? 0) < 8192) {
      const batch = sim.drain(now)
      if (batch) this.send(batch)
    }
    return { sim, ms, duration: s.duration }
  }
  rendered() {
    const s = this.state
    if (!s || s.phase !== 'grid' || s.r === this.redSeen || this.disconnected || document.hidden) return
    const remaining = s.launch - this.clock.time(performance.now())
    if (remaining > CHECK_LIGHTS || remaining < COMMIT_START) return
    this.redSeen = s.r
    this.send({ t: 'lit', r: s.r })
  }
  menu() {
    if (!this.running || this.ended) return
    if (this.menuOpen) return this.action('resume')
    this.menuOpen = true
    this.panel.open(
      'menu',
      `<div class="pit-heading"><h2 id="pit-title">Race menu</h2><p>The race is still running.</p></div>
      ${pitButton('resume', 'Resume')}
      <div class="pit-tools">${pitButton('camera', 'Camera', true)}${pitButton('sound', this.hooks.sound() ? 'Mute' : 'Sound on', true)}</div>
      <div class="pit-tools">${pitButton('hud', this.hideHud ? 'Show HUD' : 'Hide HUD', true)}${pitButton('recover', 'Recover car', true)}</div>
      ${pitButton('exit', 'Leave race', true)}`,
      'resume',
      false,
    )
  }
  private speaker() {
    const button = this.panel.button('audio')
    const on = this.hooks.sound()
    if (!button || button.getAttribute('aria-pressed') === String(on)) return
    button.title = on ? 'Mute' : 'Enable sound'
    button.setAttribute('aria-pressed', String(on))
    button.innerHTML = icon(on ? 'sound' : 'mute')
  }
  private action(a: string) {
    const s = this.state
    if (!s) return
    if (a === 'audio' && s.phase === 'lobby') {
      this.hooks.toggle()
      return this.speaker()
    }
    if (a === 'ready' && this.ticket && !document.hidden && s.phase === 'lobby' && this.connected) {
      this.panel.button('ready')!.disabled = true
      this.send({ t: 'ready', tag: this.ticket.tag, r: s.r })
    } else if (
      a === 'again' &&
      s.phase === 'result' &&
      !document.hidden &&
      this.connected &&
      this.synced &&
      s.prepared[this.panel.seat]
    ) {
      this.panel.button('again')!.disabled = true
      this.send({ t: 'again', r: s.r })
    } else if (this.menuOpen) {
      if (a === 'sound') {
        this.hooks.toggle()
        this.panel.button('sound')!.textContent = this.hooks.sound() ? 'Mute' : 'Sound on'
        return
      }
      if (a === 'hud') this.hideHud = !this.hideHud
      if (a === 'camera') this.hooks.camera()
      if (a === 'recover') this.hooks.recover()
      this.menuOpen = false
      this.panel.hide()
      this.hooks.resume()
    }
  }
  private results(outcome: Outcome) {
    const { times, winner, margin, why } = outcome,
      me = this.panel.seat
    if (why === 'left' && !times.some(Boolean)) {
      this.panel.open(
        'result',
        `<div class="pit-heading"><p class="pit-name"></p><h2 id="pit-title">Driver left</h2><p>You win by default.</p></div>${pitButton('exit', 'Back to home')}`,
        'exit',
        false,
      )
      this.panel.el.querySelector('.pit-name')!.textContent = this.panel.title
      return
    }
    const first = winner ?? 0
    const order = [first, 1 - first]
    const title =
      margin === 0
        ? 'Dead heat'
        : winner === null
          ? 'Time’s up'
          : winner === me
            ? 'You won'
            : 'Your friend won'
    const label =
      margin === null
        ? why === 'left'
          ? 'Driver left'
          : 'Time limit reached'
        : margin === 0
          ? 'Same millisecond'
          : (margin < 1000 ? margin + ' ms' : (margin / 1000).toFixed(3) + ' s') + ' apart'
    this.panel.open(
      'result',
      `<div class="pit-heading"><p class="pit-name"></p><h2 id="pit-title">${title}</h2><p>${label}</p></div>
      <div class="pit-drivers">${order.map((i) => `<div>${driverBadge(i, me)}<strong>${times[i] ? time(times[i]) : 'DNF'}</strong></div>`).join('')}</div>
      <div class="pit-tools">${pitButton('again', 'Rematch')}${pitButton('exit', 'Leave', true)}</div>
      <p role="status"></p>`,
      'again',
      false,
    )
    this.panel.el.querySelector('.pit-name')!.textContent = this.panel.title
  }
}
