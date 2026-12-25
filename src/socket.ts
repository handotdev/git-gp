export class ExpiredRoom extends Error {}
export async function socketURL(path: '/api/room' | '/api/race', invite?: string) {
  if (import.meta.env.VITE_ROOM_URL) {
    const configured = new URL(import.meta.env.VITE_ROOM_URL)
    if (path === '/api/race') configured.pathname = configured.pathname.replace(/\/room$/, '/race')
    return configured.href
  }
  if (import.meta.env.GP_PREVIEW_RACES) {
    // Every invite from one window shares the same public prefix. Do not
    // put the secret part, the calendar or seat ticket into an HTTP request.
    const shard = invite?.slice(0, 6)
    if (shard && !/^[0-9a-f]{6}$/.test(shard)) throw new ExpiredRoom()
    const r = await fetch('/api/arena', {
      method: 'POST',
      headers: { 'x-gp-rooms': '1', ...(shard && { 'x-gp-window': shard }) },
      signal: AbortSignal.timeout(25000),
    })
    if (r.status === 410) throw new ExpiredRoom()
    if (!r.ok) throw Error('Unavailable')
    const { endpoint } = await r.json()
    if (typeof endpoint !== 'string' || !/^wss:\/\/[a-z0-9.-]+\.vercel\.run$/i.test(endpoint)) throw Error()
    return endpoint + path
  }
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path
}
