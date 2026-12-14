import './game.css'
import './cover.css'
import { mountCover } from './cover.ts'
import { svgMark } from './identity.ts'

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

function landing() {
  mountCover(
    ui,
    async (command, current, name) => {
      const app = await game()
      if (current()) await app.fromHome(command, current, name)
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

function openLink() {
  const boot = document.getElementById('boot')
  if (boot) boot.innerHTML = '<span role="status" aria-label="Loading git.gp">' + svgMark() + '</span>'
  game()
    .then((app) => app.boot())
    .catch(failed)
}
const query = new URLSearchParams(location.search)
if (location.hash || ['film', 'reel', 'example'].some((key) => query.has(key))) openLink()
else {
  landing()
  if (import.meta.env.DEV) void game().catch(failed)
}
window.addEventListener('hashchange', openLink)

// Handles can be pasted with or without the leading @ in either race mode.
document.addEventListener('input', ({ target }) => {
  if (target instanceof HTMLInputElement && target.matches('#user, #duel .field input')) {
    target.closest('label')?.classList.toggle('has-prefix', target.value.trimStart().startsWith('@'))
  }
})

// Hold throttle through a cold start, even while the game module loads.
addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || e.target instanceof HTMLInputElement) return
  if (driveKeys.has(e.code)) physical.add(e.code)
  if (!ui.querySelector('.home') || ui.inert || e.repeat) return
  if (e.code === 'KeyN')
    game()
      .then((app) => app.fromHome('night', () => true))
      .catch(failed)
  if (
    e.key === 'Enter' &&
    !(e.target instanceof HTMLButtonElement) &&
    !ui.querySelector('[aria-busy=true], [aria-expanded=true]')
  )
    ui.querySelector<HTMLButtonElement>('[data-do=example]')?.click()
})
addEventListener('keyup', (e) => physical.delete(e.code))
addEventListener('blur', () => physical.clear())
