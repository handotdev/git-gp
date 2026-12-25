import { miniature } from './livery.ts'
import { byline, navigation, mountNavigation } from './navigation.ts'
import { handleOK } from './calendar.ts'
import { userName } from './conditions.ts'
import { svgMark } from './identity.ts'

// The landing screen is all type and vector paths. Keep the game behind
// the two ways to start so a visit doesn't depend on a GPU or a model.
function homePage() {
  return `<div class="page home">
    <div class="start">
      <div class="signature" role="img" aria-label="git.gp">${svgMark()}</div>
      <h1>Your commits build the track.</h1>
      <fieldset class="player-choice" aria-label="Race mode">
        ${['Single player', 'Play with friend']
          .map(
            (title, i) => `<label>
          <input type="radio" name="players" value="${i ? 'friend' : 'solo'}" ${i ? '' : 'checked'}>
          <span class="pick" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="m4.3 8 2.4 2.3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          ${miniature(i ? 'two' : 'one')}<span>${title}</span>
        </label>`,
          )
          .join('')}
      </fieldset>
      <form id="solo" novalidate>
        <label for="user"><span aria-hidden="true">@</span>
          <input id="user" name="user" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="2048" enterkeyhint="go" required placeholder="GitHub username" aria-label="GitHub username" aria-describedby="lookup-note">
        </label>
        <button type="submit">
          <span>Race</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M3 10h14m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </form>
      <div class="below">
        <p id="lookup-note" role="status"></p>
        <button type="button" data-do="example">Race demo track</button>
        <span class="pending" role="status"></span>
      </div>
    </div>
    ${byline}
    ${navigation(
      `        <button type="button" data-do="cup">Home &amp; Away</button>
        <button type="button" data-do="guide">How to drive</button>
        <button type="button" data-do="options">Settings</button>
`,
    )}
  </div>`
}

type Run = (command: string, current: () => boolean, name?: string) => Promise<void>

export function mountCover(container: HTMLElement, run: Run, prepare: () => void) {
  container.innerHTML = homePage()
  const root = container.firstElementChild as HTMLElement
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
  mountNavigation(root, () => {
    reset()
    prepare()
  })
  async function activate(button: HTMLButtonElement) {
    if (button.disabled) return
    reset()
    const ticket = request
    const current = () => root.isConnected && ticket === request
    const personal = button === submit
    const name = personal ? userName(input.value) : undefined
    if (personal && !handleOK(name)) {
      input.setAttribute('aria-invalid', 'true')
      note.textContent = name ? 'Check the GitHub username and try again.' : 'Enter a GitHub username.'
      input.focus()
      return
    }
    const friend =
      (personal || button === demo) &&
      root.querySelector<HTMLInputElement>('input[name=players]:checked')?.value === 'friend'
    if (friend) {
      input.blur()
      await run('friend', current, name)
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
    if (button?.dataset.do) void activate(button)
  }
  const players = root.querySelector('fieldset')!
  players.addEventListener('change', reset)
  players.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.stopPropagation()
      e.preventDefault()
      e.target.click()
    }
  })
  input.oninput = reset
  input.onfocus = prepare
  demo.onpointerenter = prepare
}
