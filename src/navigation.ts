export const byline = `<a class="byline" href="https://x.com/handotdev" target="_blank" rel="noopener noreferrer" aria-label="Built by handotdev on X">Built by <span>handotdev</span></a>`

export function navigation(items: string) {
  return `<div class="navigation">
    <button type="button" class="toggle" aria-label="Menu" aria-expanded="false" aria-controls="game-links">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round">
        <path d="M2 9h20"/><path d="M2 15h20"/>
      </svg>
    </button>
    <nav id="game-links" aria-label="Game" hidden>${items}</nav>
  </div>`
}

// Both screens use the same disclosure. Keep the current screen out of
// the tab order until the player makes a choice or closes the menu.
export function mountNavigation(root: HTMLElement, onOpen?: () => void) {
  const nav = root.querySelector<HTMLElement>('.navigation')!
  const control = nav.querySelector<HTMLButtonElement>('.toggle')!
  const panel = nav.querySelector<HTMLElement>('nav')!
  const content = root.querySelectorAll<HTMLElement>(':scope > :not(.navigation)')
  function open(show: boolean) {
    panel.hidden = !show
    control.setAttribute('aria-expanded', String(show))
    for (const el of content) el.inert = show
    control.focus({ preventScroll: true })
    if (show) onOpen?.()
  }
  nav.onclick = (e) => {
    const button = (e.target as Element).closest('button')
    if (!button || button === control) {
      e.stopPropagation()
      open(button === control && panel.hidden)
    } else {
      open(false)
    }
  }
  nav.onkeydown = (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      e.stopPropagation()
      open(false)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      if (panel.hidden) open(true)
      const items = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not([hidden])'))
      const idx = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? idx + 1 : idx < 0 ? items.length - 1 : idx - 1
      items[(next + items.length) % items.length].focus()
    }
  }
}
