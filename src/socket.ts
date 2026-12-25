export async function socketURL(path: '/api/room' | '/api/race') {
  if (import.meta.env.VITE_ROOM_URL) {
    const configured = new URL(import.meta.env.VITE_ROOM_URL)
    if (path === '/api/race') configured.pathname = configured.pathname.replace(/\/room$/, '/race')
    return configured.href
  }
  if (import.meta.env.GP_PREVIEW_RACES) {
    const r = await fetch('/api/arena', {
      method: 'POST',
      headers: { 'x-gp-rooms': '1' },
      signal: AbortSignal.timeout(25000),
    })
    if (!r.ok) throw Error('Unavailable')
    const { endpoint } = await r.json()
    if (typeof endpoint !== 'string' || !/^wss:\/\/[a-z0-9.-]+\.vercel\.run$/i.test(endpoint)) throw Error()
    return endpoint + path
  }
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path
}
