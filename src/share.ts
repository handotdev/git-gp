import './share.css'
import { icon } from './shell.ts'
import { capture } from './analytics.ts'

const xLogo =
  '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 3h6.2l5.28 7.05L19.68 3h2.05l-7.3 8.29L22 21h-6.18l-5.68-7.34L3.69 21H1.63l7.57-8.6L2 3Zm3 1.5 11.56 15h2.4L7.45 4.5H5Z"/></svg>'
export function shareSheet(link: boolean) {
  return `<div class="share-print" aria-busy="true">
      <img alt="Your race poster" width="1800" height="2250" hidden>
      <span role="status">Making poster…</span>
    </div>
    <div class="share-actions">
      <h2>Share</h2>
      <div class="share-choices">
        <a data-share="x" target="_blank" rel="noopener noreferrer">${xLogo} Post on X</a>
        ${link ? `<button data-share="link">${icon('link')}<span aria-live="polite">Share link</span></button>` : `<button data-do="file">${icon('down')} Save replay</button>`}
        <hr>
        <button data-share="native" disabled>${icon('up')} Share poster</button>
        <button data-share="image" hidden>${icon('copy')} Copy image</button>
        <button data-share="save" disabled>${icon('down')} Download poster</button>
      </div>
      <input readonly hidden id="link" aria-label="Share link">
      <span role="status" class="share-status"></span>
    </div>`
}

type Options = {
  link: string
  post: string
  socialURL: string
  poster: () => Promise<File>
  save: (file: File) => void
}

// Render the PNG before a share gesture. Both clipboard writes and the OS
// share picker need to start on the user's click, including on mobile Safari.
export async function mountShare(root: HTMLElement, options: Options) {
  const find = (s: string) => root.querySelector<HTMLElement>(s)!
  const control = (action: string) =>
    root.querySelector<HTMLButtonElement>('[data-share="' + action + '"]')!
  const box = find('.share-print')
  const preview = box.querySelector('img')!
  const state = find('.share-status')
  const input = root.querySelector<HTMLInputElement>('#link')!
  const openX = root.querySelector<HTMLAnchorElement>('a[data-share=x]')!
  const intent = new URL('https://x.com/intent/tweet')
  // Send one complete message so the composer preserves the line before
  // the link, including when the track URL has a query or replay hash.
  const message = options.post + '\n' + options.socialURL
  intent.searchParams.set('text', message)
  input.value = options.link
  let file: File | undefined
  let copyTimer: number | undefined
  async function copyLink() {
    const label = find('[data-share=link] span')
    try {
      await navigator.clipboard.writeText(options.link)
    } catch {
      if (!root.isConnected) return
      label.textContent = 'Share link'
      input.hidden = false
      input.focus()
      input.select()
      state.textContent = 'Select Copy to share this link.'
      return
    }
    capture('share_action', { method: 'link_copied' })
    if (!root.isConnected) return
    clearTimeout(copyTimer)
    label.textContent = 'Link copied'
    copyTimer = window.setTimeout(() => {
      label.textContent = 'Share link'
    }, 2000)
  }
  async function run(action: string) {
    state.textContent = ''
    input.hidden = true
    if (action === 'link') return copyLink()
    if (action === 'x' && openX.href) capture('share_action', { method: 'x_composer' })
    if (!file) return
    if (action === 'save') {
      options.save(file)
      capture('share_action', { method: 'poster_download' })
      state.textContent = 'Poster downloaded'
    } else if (action === 'native') {
      try {
        await navigator.share({ files: [file], text: message })
        capture('share_action', { method: 'poster_shared' })
      } catch (e) {
        if ((e as Error).name !== 'AbortError')
          state.textContent = 'Can’t share here. Download the poster instead.'
      }
    } else if (action === 'image' || action === 'x') {
      let copied = false
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })])
        copied = true
      } catch {
        // Some browsers allow text copies but do not accept PNG data.
      }
      if (!root.isConnected) return
      if (action === 'image') {
        if (copied) capture('share_action', { method: 'poster_copied' })
        state.textContent = copied ? 'Poster copied' : 'Copy unavailable. Download the poster instead.'
        return
      }
      // The anchor opens X on the original click, even while the clipboard
      // write is pending. The composer can receive text and a link directly.
      if (!copied) options.save(file)
      state.textContent = copied
        ? 'Poster copied. Paste it into your post.'
        : 'Attach the downloaded poster to your post.'
    }
  }
  root.onclick = (e) => {
    const action = (e.target as Element).closest<HTMLElement>('[data-share]')?.dataset.share
    if (action)
      void run(action).catch(() => {
        state.textContent = 'Couldn’t share. Try downloading instead.'
      })
  }
  try {
    const png = await options.poster()
    if (!root.isConnected) return
    file = png
    const url = URL.createObjectURL(file)
    preview.onload = preview.onerror = () => URL.revokeObjectURL(url)
    preview.src = url
    preview.hidden = false
    box.querySelector('span')!.hidden = true
    control('save').disabled = false
    const native = !!navigator.share && !!navigator.canShare?.({ files: [file] })
    control('native').hidden = !native
    control('native').disabled = !native
    control('image').hidden = native || !window.ClipboardItem || !navigator.clipboard?.write
  } catch {
    if (!root.isConnected) return
    box.querySelector('span')!.textContent = 'Poster unavailable'
    control('native').hidden = true
  } finally {
    openX.href = intent.href
    box.setAttribute('aria-busy', 'false')
  }
}
