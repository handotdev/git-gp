import './game.css'
import './cover.css'
import { Garage } from './garage.ts'
import { isInvitePath } from './cards.ts'
import { mountCover } from './cover.ts'
import { svgMark } from './identity.ts'
import { githubOwner, profileName } from './conditions.ts'
import { capture, startAnalytics } from './analytics.ts'

// No graphics code on a cold visit. The first sign of intent can fetch the
// game in parallel with typing, without creating a WebGL context.
const ui = document.getElementById('ui')!
type Game = ReturnType<(typeof import('./main.ts'))['startGame']>
const physical = new Set<string>()
const driveKeys = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowDown',
  'ArrowUp',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyW',
  'KeyB',
  'ShiftLeft',
  'ShiftRight',
])
let session: Promise<Game> | undefined
const connectionError = 'The game couldn’t load. Check your connection and refresh.'
function game() {
  return (session ??= import('./main.ts').then(
    ({ startGame }) => startGame(landing, physical),
    () => {
      throw Error(connectionError)
    },
  ))
}

let garage: Garage | undefined
function privateRace(name?: string, id?: string) {
  if (garage) return
  garage = new Garage(
    name,
    id,
    () => {
      garage = undefined
    },
    (panel) => {
      game()
        .then((app) => {
          if (panel.active) app.connect(panel)
        })
        .catch(() => panel.error('Couldn’t load the game', connectionError))
    },
  )
}
window.addEventListener('popstate', () => garage?.exit(true))

function landing() {
  mountCover(
    ui,
    async (command, current, name) => {
      if (garage) return
      if (command === 'friend') return privateRace(name)
      const track = command === 'profile' ? 'github' : command === 'example' ? 'demo' : undefined
      if (track) capture('track_requested', { track_type: track })
      try {
        const app = await game()
        if (current()) await app.fromHome(command, current, name)
      } catch (e) {
        if (track && current()) capture('track_load_failed', { track_type: track })
        throw e
      }
    },
    () => {
      // A hover can prepare the game, but only a requested action
      // should surface an error if the network is unavailable.
      void game().catch(() => {})
    },
  )
  fitViewport()
}

// Some phone keyboards cover the bottom of a fixed layout. Keep the
// form in the visible part without resizing the game or fighting zoom.
function fitViewport() {
  const viewport = window.visualViewport
  const home = ui.querySelector<HTMLElement>('.home')
  if (!home || !viewport) return
  const compact = Math.abs(viewport.scale - 1) < 0.01 && innerHeight - viewport.height > 100
  home.toggleAttribute('data-keyboard', compact)
  home.toggleAttribute('data-short', compact && viewport.height < 315)
  home.style.height = compact ? viewport.height + 'px' : ''
  home.style.top = compact ? viewport.offsetTop + 'px' : ''
}
window.visualViewport?.addEventListener('resize', fitViewport)
window.visualViewport?.addEventListener('scroll', fitViewport)

function failed() {
  const target = document.getElementById('lookup-note') ?? document.getElementById('boot')
  if (target) target.textContent = connectionError
}

function openLink(login?: URLSearchParams) {
  const boot = document.getElementById('boot')
  if (boot) boot.innerHTML = '<span role="status" aria-label="Loading git.gp">' + svgMark() + '</span>'
  game()
    .then((app) => app.boot(login))
    .catch(failed)
}
const query = new URLSearchParams(location.search)
const oauth = query.has('state') && (query.has('code') || query.has('error'))
// Remove the single-use OAuth response before loading any optional modules.
if (oauth) history.replaceState(null, '', location.pathname)
startAnalytics(oauth)
const invite = location.hash.startsWith('#race=') ? location.hash.slice(6) : undefined
if ((invite !== undefined || isInvitePath(location.pathname)) && !oauth) {
  landing()
  privateRace(undefined, invite || '-')
} else if (oauth) openLink(query)
else if (location.hash || ['film', 'reel', 'example'].some((key) => query.has(key))) openLink()
else {
  landing()
  // Use the real form so errors, cancellation, and loading are identical
  // whether a player entered a handle here or opened a friend's link.
  const name = profileName(location.pathname)
  if (name) {
    ui.querySelector<HTMLInputElement>('#user')!.value = name
    ui.querySelector<HTMLFormElement>('#solo')!.requestSubmit()
  }
  if (import.meta.env.DEV) void game().catch(failed)
}
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#race=')) {
    // Pasting an invite over an active race can be a same-document navigation.
    // Finish any pending solo load or dialog by starting with a fresh document.
    if (!ui.querySelector('.home') || ui.inert || ui.querySelector('[aria-busy=true]'))
      return location.reload()
    privateRace(undefined, location.hash.slice(6) || '-')
  } else if (location.hash || !ui.querySelector('.home')) openLink()
})

// A link should replace the handle even if the field already contains one.
const fields = '#user, #duel .field input'
document.addEventListener('paste', (e) => {
  const input = e.target
  if (!(input instanceof HTMLInputElement) || !input.matches(fields)) return
  const name = githubOwner(e.clipboardData?.getData('text/plain') ?? '')
  if (!name) return
  e.preventDefault()
  input.value = name
  input.dispatchEvent(new Event('input', { bubbles: true }))
})

document.addEventListener('input', (event) => {
  const target = event.target
  if (target instanceof HTMLInputElement && target.matches(fields)) {
    // Drop, browser autofill and mobile keyboards may skip the paste event.
    // Leave a URL that someone is typing one letter at a time alone.
    const typing =
      event instanceof InputEvent && event.inputType === 'insertText' && event.data?.length === 1
    const name = !typing && githubOwner(target.value)
    if (name) target.value = name
    target.closest('label')?.classList.toggle('has-prefix', target.value.trimStart().startsWith('@'))
  }
})

// Hold throttle through a cold start, even while the game module loads.
addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || e.target instanceof HTMLInputElement) return
  if (driveKeys.has(e.code)) physical.add(e.code)
  if (garage || !ui.querySelector('.home') || ui.inert || e.repeat) return
  if (e.code === 'KeyN')
    game()
      .then((app) => app.fromHome('night', () => true))
      .catch(failed)
  if (
    e.key === 'Enter' &&
    !(e.target instanceof HTMLButtonElement) &&
    !(e.target instanceof HTMLAnchorElement) &&
    !ui.querySelector('[aria-busy=true], [aria-expanded=true]')
  )
    ui.querySelector<HTMLButtonElement>('[data-do=example]')?.click()
})
addEventListener('keyup', (e) => physical.delete(e.code))
addEventListener('blur', () => physical.clear())
