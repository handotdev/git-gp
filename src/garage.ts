import { miniature, numberFor } from './livery.ts'
import type { Seat } from './contact.ts'
import type { Status } from './race.ts'
import './garage.css'

const key = (id: string) => 'gp.seat.' + id
const closeButton = `<button type="button" class="pit-x" data-pit="exit" aria-label="Leave"><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><path d="m5 5 10 10M5 15 15 5"/></svg></button>`
const shareIcon = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-4 4 4-4 4 4M8 11H5v10h14V11h-3"/></svg>`
export const pitButton = (name: string, text: string, secondary = false) =>
  `<button type="button" class="pit-action${secondary ? ' light' : ''}" data-pit="${name}">${text}</button>`
export const driverBadge = (seat: number, me: number) =>
  `<span class="pit-driver">${miniature(seat ? 'blue' : 'one')}<strong>${seat === me ? 'You' : 'Friend'}</strong><b class="${seat ? 'cobalt' : 'flame'}">${numberFor(seat)}</b></span>`

// Native top layer keeps the modal above WebGL, traps focus, and leaves
// the underlying form intact while the game and calendar load.
export class Garage {
  el = document.createElement('dialog')
  name?: string
  id?: string
  ticket?: string
  seat: Seat = 0
  url = ''
  trigger: HTMLElement | null
  title = 'Demo track'
  action: (id: string) => void = () => {}
  cleanup = () => {}
  exit: (back?: boolean) => void
  private copied = 0
  private started = false
  private phase = ''
  constructor(
    name: string | undefined,
    id: string | undefined,
    close: () => void,
    join: (panel: Garage) => void,
  ) {
    this.name = name
    this.id = id
    this.trigger = document.querySelector(id ? '#user' : name ? '#solo button' : '[data-do="example"]')
    if (id) {
      try {
        this.ticket = sessionStorage.getItem(key(id)) ?? undefined
      } catch {}
    } else history.pushState({ privateRace: true }, '', location.href)
    const el = this.el
    el.className = 'gp-room'
    el.setAttribute('aria-labelledby', 'pit-title')
    document.body.append(el)
    this.exit = (back = false) => {
      if (!el.isConnected) return
      clearTimeout(this.copied)
      if (this.id)
        try {
          sessionStorage.removeItem(key(this.id))
        } catch {}
      el.close()
      el.remove()
      this.cleanup()
      if (!back)
        history.replaceState(null, '', '/' + (location.search === '?night=1' ? location.search : ''))
      close()
      if (this.trigger?.isConnected) this.trigger.focus({ preventScroll: true })
      else document.querySelector<HTMLInputElement>('#user')?.focus({ preventScroll: true })
    }
    el.oncancel = (e) => {
      e.preventDefault()
      this.cancel()
    }
    el.onkeydown = (e) => {
      if (
        e.key === 'Escape' ||
        (this.phase === 'menu' && e.code === 'KeyP' && !e.metaKey && !e.altKey && !e.ctrlKey)
      ) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) this.cancel()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>('button:enabled,input')].filter(
        (i) => i.getClientRects().length,
      )
      if (!items.length) return
      if (
        e.shiftKey &&
        (document.activeElement === items[0] || document.activeElement?.id === 'pit-title')
      ) {
        e.preventDefault()
        items.at(-1)!.focus()
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault()
        items[0].focus()
      }
    }
    const start = () => {
      if (this.started) return
      this.started = true
      this.busy(
        this.ticket
          ? 'Reconnecting…'
          : id
            ? 'Joining race…'
            : name
              ? 'Loading your track…'
              : 'Creating room…',
      )
      join(this)
    }
    el.onclick = (e) => {
      e.stopPropagation()
      const target = (e.target as Element).closest<HTMLElement>('[data-pit]')
      const a = target?.dataset.pit
      if (a === 'exit') this.exit()
      else if (a === 'join') start()
      else if (a === 'copy') void this.copy()
      else if (a === 'share') void this.share()
      else if (a) this.action(a)
    }
    if (id && !/^[a-zA-Z0-9_-]{32}$/.test(id))
      this.error(
        'Invite unavailable',
        'Check that you have the entire link, or ask your friend for a new one.',
      )
    else if (id && !this.ticket) {
      this.open(
        'join',
        `<div class="pit-welcome">${miniature('blue')}<h2 id="pit-title">Join your friend</h2><p>You’ll drive the blue car, 24.</p></div>${pitButton('join', 'Join race')}`,
        'join',
      )
    } else start()
  }
  private cancel() {
    if (this.phase === 'menu') this.action('resume')
    else this.exit()
  }
  get active() {
    return this.el.isConnected
  }
  open(phase: string, body: string, focus = 'title', closable = true) {
    if (!this.active) return
    const el = this.el
    this.phase = phase
    el.dataset.page = phase
    el.innerHTML = (closable ? closeButton : '') + body
    // A held Enter from Join must never activate Leave. The title gives
    // screen readers the new state without focusing the close button.
    const target = focus === 'title' ? el.querySelector<HTMLElement>('#pit-title') : this.button(focus)
    if (target) {
      if (focus === 'title') target.tabIndex = -1
      target.autofocus = true
    }
    if (!el.open) el.showModal()
    target?.focus({ preventScroll: true })
  }
  hide() {
    this.phase = ''
    this.el.close()
    this.el.replaceChildren()
  }
  button(name: string) {
    return this.el.querySelector<HTMLButtonElement>('[data-pit="' + name + '"]')
  }
  busy(text: string) {
    this.open(
      'busy',
      `<h2 id="pit-title">${this.id ? 'Private race' : 'Invite a friend'}</h2><p role="status" class="pit-loading"></p>`,
    )
    this.note(text)
  }
  note(text: string) {
    const item = this.el.querySelector('[role=status]')
    if (item && item.textContent !== text) item.textContent = text
  }
  error(title: string, text: string) {
    this.open(
      'error',
      `<h2 id="pit-title"></h2><p role="alert"></p>${pitButton('exit', 'Back to home')}`,
      'exit',
      false,
    )
    this.el.querySelector('h2')!.textContent = title
    this.el.querySelector('p')!.textContent = text
  }
  assigned(id: string, ticket: string, seat: Seat, track: string) {
    this.id = id
    this.ticket = ticket
    this.seat = seat
    this.title = track
    this.url =
      location.origin + '/' + (location.search === '?night=1' ? location.search : '') + '#race=' + id
    try {
      sessionStorage.setItem(key(id), ticket)
    } catch {}
    if (location.href !== this.url) history.replaceState({ privateRace: true }, '', this.url)
  }
  lobby(state: Status) {
    const host = this.seat === 0
    if (this.phase !== 'lobby') {
      const share = host && typeof navigator.share === 'function'
      this.open(
        'lobby',
        `<button type="button" class="pit-audio" data-pit="audio" aria-label="Sound"></button>
        <div class="pit-heading"><h2 id="pit-title">${host ? 'Invite a friend' : 'You’re in'}</h2><p class="pit-name"></p></div>
      ${host ? `<div class="pit-link"><input aria-label="Invite link" readonly spellcheck="false" inputmode="none">${pitButton('copy', 'Copy link')}${share ? '<button class="pit-share" aria-label="Share invite" data-pit="share">' + shareIcon + '</button>' : ''}</div>` : ''}
      <div class="pit-drivers" aria-live="polite">${[0, 1].map((s) => `<div>${driverBadge(s, this.seat)}<span class="pit-state"></span></div>`).join('')}</div>
      <p role="status"></p>
      ${host ? pitButton('ready', 'Start race') : ''}`,
        host ? 'copy' : 'title',
      )
      this.el.querySelector('.pit-name')!.textContent = this.title
      const link = this.el.querySelector('input')
      if (link) {
        link.value = this.url
        link.onfocus = link.onclick = () => link.select()
      }
    }
    const both = state.connected.every(Boolean)
    const prepared = state.prepared.every(Boolean)
    this.el.querySelectorAll<HTMLElement>('.pit-state').forEach((el, i) => {
      const text = !state.connected[i]
        ? 'Waiting'
        : state.ready[i] || (state.prepared[i] && i === 0)
          ? 'Ready'
          : 'Loading…'
      if (text !== el.textContent) el.textContent = text
      el.classList.toggle('online', state.connected[i])
    })
    const start = this.button('ready')
    if (start) {
      start.hidden = !both
      start.disabled = !prepared || !state.ready[1] || state.ready[0]
    }
    this.note(
      state.r > 0 && both && (!prepared || !state.ready[1])
        ? 'Start paused. Waiting for both drivers…'
        : !both
          ? host
            ? 'Share the link to bring your friend in.'
            : 'Waiting for the host to reconnect…'
          : !prepared
            ? 'Preparing both cars…'
            : host
              ? state.ready[1]
                ? state.r > 0
                  ? 'Both drivers are back. Start when ready.'
                  : 'Both drivers ready.'
                : 'Waiting for your friend…'
              : 'Waiting for the host to start…',
    )
  }
  private manual() {
    const field = this.el.querySelector('input')
    field?.focus()
    field?.select()
    this.note('Link selected. Copy it from the field above.')
  }
  private async copy() {
    const button = this.button('copy')!
    try {
      await navigator.clipboard.writeText(this.url)
      button.textContent = 'Copied'
      clearTimeout(this.copied)
      this.copied = window.setTimeout(() => (button.textContent = 'Copy link'), 1900)
    } catch {
      this.manual()
    }
  }
  private async share() {
    try {
      await navigator.share({ title: 'Race me on git.gp', url: this.url })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) this.manual()
    }
  }
}
