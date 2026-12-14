import { handleOK } from './calendar.ts'
import { svgMark } from './identity.ts'

// The landing screen is all type and vector paths. Keep the game behind
// the two ways to start so a visit doesn't depend on a GPU or a model.
function homePage() {
  return `<div class="page home">
    <div class="start">
      <div class="signature" role="img" aria-label="git.gp">${svgMark()}</div>
      <h1>Your commits build the track.</h1>
      <form id="solo" novalidate>
        <label for="user"><span aria-hidden="true">@</span>
          <input id="user" name="user" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40" enterkeyhint="go" required placeholder="GitHub username" aria-label="GitHub username" aria-describedby="lookup-note">
        </label>
        <button type="submit">
          <span>Race</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M3 10h14m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </form>
      <div class="below">
        <p id="lookup-note" role="status"></p>
        <button type="button" data-do="example">Race demo</button>
        <span class="pending" role="status"></span>
      </div>
    </div>
    <div class="navigation">
      <button type="button" class="toggle" aria-label="Menu" aria-expanded="false" aria-controls="game-links">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round">
          <path d="M2 9h20"/><path d="M2 15h20"/>
        </svg>
      </button>
      <nav id="game-links" aria-label="Game" hidden>
        <button type="button" data-do="cup">Race a friend</button>
        <button type="button" data-do="guide">How to drive</button>
        <button type="button" data-do="options">Settings</button>
      </nav>
    </div>
  </div>`
}

type Run = (command: string, current: () => boolean, name?: string) => Promise<void>

export function mountCover(container: HTMLElement, run: Run, prepare: () => void) {
  container.innerHTML = homePage()
  const root = container.firstElementChild as HTMLElement
  const control = root.querySelector<HTMLButtonElement>('.toggle')!
  const panel = root.querySelector<HTMLElement>('#game-links')!
  const nav = control.parentElement!
  const start = root.querySelector<HTMLElement>('.start')!
  const input = root.querySelector<HTMLInputElement>('#user')!
  const form = root.querySelector<HTMLFormElement>('#solo')!
  const submit = form.querySelector('button')!
  const note = root.querySelector<HTMLElement>('#lookup-note')!
  const status = root.querySelector<HTMLElement>('.pending')!
  const demo = root.querySelector<HTMLButtonElement>('[data-do=example]')!
  let request = 0
  function reset() {
    request++
    for (const button of [submit, demo]) {
      button.removeAttribute('aria-busy')
      button.disabled = false
    }
    input.removeAttribute('aria-invalid')
    note.textContent = ''
    status.textContent = ''
  }
  function open(show: boolean) {
    panel.hidden = !show
    control.setAttribute('aria-expanded', String(show))
    start.inert = show
    if (show) {
      control.focus({ preventScroll: true })
      reset()
      prepare()
    }
  }
  async function activate(button: HTMLButtonElement) {
    if (button.disabled) return
    reset()
    const ticket = request
    const current = () => root.isConnected && ticket === request
    const personal = button === submit
    const name = personal ? input.value.trim().replace(/^@/, '') : undefined
    if (personal && !handleOK(name)) {
      input.setAttribute('aria-invalid', 'true')
      note.textContent = name ? 'Check the GitHub username and try again.' : 'Enter a GitHub username.'
      input.focus()
      return
    }
    if (personal || button === demo) {
      status.textContent = personal ? 'Loading your track…' : 'Loading demo…'
      button.setAttribute('aria-busy', 'true')
      button.disabled = true
      input.blur()
    }
    try {
      await run(button.dataset.do ?? 'profile', current, name)
    } catch (e) {
      if (!current()) return
      note.textContent = e instanceof Error ? e.message : 'Could not load the game. Try again.'
      if (personal) input.setAttribute('aria-invalid', 'true')
    } finally {
      if (current()) {
        status.textContent = ''
        button.removeAttribute('aria-busy')
        button.disabled = false
      }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    e.stopPropagation()
    void activate(submit)
  }
  root.onclick = (e) => {
    e.stopPropagation()
    const button = (e.target as Element).closest<HTMLButtonElement>('button')
    if (button === control) {
      open(panel.hidden)
      return
    }
    if (!panel.hidden) {
      open(false)
      if (button && panel.contains(button)) control.focus({ preventScroll: true })
    }
    if (button?.dataset.do) void activate(button)
  }
  nav.onkeydown = (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      e.stopPropagation()
      open(false)
      control.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      if (panel.hidden) open(true)
      const items = Array.from(panel.querySelectorAll('button'))
      const idx = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? idx + 1 : idx < 0 ? items.length - 1 : idx - 1
      items[(next + items.length) % items.length].focus()
    }
  }
  input.oninput = reset
  input.onfocus = prepare
  demo.onpointerenter = prepare
}
