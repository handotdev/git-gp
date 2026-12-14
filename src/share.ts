import './share.css'
import { icon } from './shell.ts'

const xLogo =
  '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 3h6.2l5.28 7.05L19.68 3h2.05l-7.3 8.29L22 21h-6.18l-5.68-7.34L3.69 21H1.63l7.57-8.6L2 3Zm3 1.5 11.56 15h2.4L7.45 4.5H5Z"/></svg>'
export function shareSheet(track: boolean, link: boolean) {
  return `<div class="share-print" aria-busy="true">
      <img alt="Your race poster" width="1800" height="2250" hidden>
      <span role="status">Making poster…</span>
    </div>
    <div class="share-actions">
      <h2>Share</h2>
      <div class="share-choices">
        <button data-share="x" disabled>${xLogo} Post on X</button>
        <button data-share="native" disabled>${icon('up')} Share poster</button>
        <button data-share="image" hidden>${icon('copy')} Copy image</button>
        <button data-share="save" disabled>${icon('down')} Download poster</button>
        <hr>
        ${link ? `<button data-share="link">${icon('link')} Copy race link</button>` : `<button data-do="file">${icon('down')} Save replay</button>`}
        ${track ? `<button data-share="track">${icon('link')} Copy track link</button>` : ''}
      </div>
      <div class="share-x" hidden>
        <p></p>
        <a target="_blank" rel="noopener noreferrer">${xLogo} Open X ${icon('arrow')}</a>
        <button data-share="back">${icon('back')} Back</button>
      </div>
      <input readonly hidden id="link" aria-label="Race link">
      <span role="status" class="share-status"></span>
    </div>`
}

type Options = {
  link: string
  track: string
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
  const shareX = find('.share-x')
  const openX = shareX.querySelector('a')!
  const intent = new URL('https://x.com/intent/tweet')
  intent.searchParams.set('text', options.post)
  intent.searchParams.set('url', options.socialURL)
  openX.href = intent.href
  input.value = options.link
  let file: File | undefined
  async function copyLink(url: string, kind: string) {
    input.value = url
    try {
      await navigator.clipboard.writeText(url)
      state.textContent = kind + ' link copied'
    } catch {
      input.hidden = false
      input.focus()
      input.select()
      state.textContent = 'Select Copy to share this link.'
    }
  }
  async function run(action: string) {
    state.textContent = ''
    input.hidden = true
    if (action === 'link') return copyLink(options.link, 'Race')
    if (action === 'track') return copyLink(options.track, 'Track')
    if (!file) return
    if (action === 'save') {
      options.save(file)
      state.textContent = 'Poster downloaded'
    } else if (action === 'native') {
      try {
        await navigator.share({ files: [file], text: options.post + ' ' + options.socialURL })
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
        state.textContent = copied ? 'Poster copied' : 'Copy unavailable. Download the poster instead.'
        return
      }
      // X's web composer accepts a caption and a URL. Let the player
      // paste the image or attach the download before choosing to post.
      if (!copied) options.save(file)
      shareX.querySelector('p')!.textContent = copied
        ? 'Poster copied. Paste it into your post on X.'
        : 'Attach the downloaded poster to your post on X.'
      find('.share-choices').hidden = true
      shareX.hidden = false
      openX.focus()
    } else if (action === 'back') {
      shareX.hidden = true
      find('.share-choices').hidden = false
      control('x').focus()
    }
  }
  root.onclick = (e) => {
    const action = (e.target as Element).closest<HTMLButtonElement>('[data-share]')?.dataset.share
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
    control('x').disabled = false
    const native = !!navigator.share && !!navigator.canShare?.({ files: [file] })
    control('native').hidden = !native
    control('native').disabled = !native
    control('image').hidden = native || !window.ClipboardItem || !navigator.clipboard?.write
  } catch {
    if (!root.isConnected) return
    box.querySelector('span')!.textContent = 'Poster unavailable'
    control('native').hidden = true
  } finally {
    box.setAttribute('aria-busy', 'false')
  }
}
