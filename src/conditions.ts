import { handleOK } from './calendar.ts'

// Only the public owner enters a lookup. Never forward the URL, its query
// string, repository path, or fragment to the calendar service.
export function githubOwner(value: string) {
  const input = value.trim()
  if (!/^(?:https?:\/\/)?(?:www\.)?github\.com\//i.test(input)) return
  try {
    const url = new URL(/^https?:/i.test(input) ? input : 'https://' + input)
    const [, first, second] = url.pathname.split('/')
    const owner = /^(?:users|orgs)$/i.test(first) ? second : first
    if (!owner) return
    const handle = decodeURIComponent(owner).replace(/^@/, '')
    if (handleOK(handle)) return handle
  } catch {
    // A malformed link falls through to the usual username validation.
  }
}

export const userName = (value: string) => githubOwner(value) ?? value.trim().replace(/^@/, '')

export function profileName(path: string) {
  const handle = /^\/([^/]+)\/?$/.exec(path)?.[1]
  return handleOK(handle) ? handle.toLowerCase() : undefined
}

// Lighting is presentation only. Sharing the choice in the URL leaves a
// v1 replay byte-for-byte identical, including its timing and best ghost.
export function racePath(tail: string, night: boolean) {
  if (tail.startsWith('/')) return tail + (night ? '?night=1' : '')
  if (!night) return '/' + tail
  return '/?night=1' + (tail.startsWith('?') ? '&' + tail.slice(1) : tail)
}
