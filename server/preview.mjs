import { setTimeout as wait } from 'node:timers/promises'

// Non-persistent sessions cannot be resumed after they stop. Allocate
// one owner per deployment and 40-minute window. The coarse window, not
// any private part of an invite, locates its owner across the boundary.
// An invited guest may look up an existing session but never create one.
const LEASE = 40 * 60_000
export function routingWindow(header, now = Date.now()) {
  const current = Math.floor(now / LEASE)
  if (header === undefined) return current.toString(16).padStart(6, '0')
  if (typeof header !== 'string' || !/^[0-9a-f]{6}$/.test(header)) return null
  const requested = Number.parseInt(header, 16)
  return requested === current || requested === current - 1 ? header : null
}
const PORT = 4267
function fail(phase, status) {
  throw Object.assign(Error('Room service unavailable'), { phase, status })
}

export async function provision({ origin, deployment, token, archive, window, join }, request = fetch) {
  if (!/^[a-f0-9]{6}$/.test(window)) fail('window')
  const name = 'gp-race-' + deployment.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() + '-' + window
  async function api(phase, path, body, binary = false) {
    const r = await request('https://api.vercel.com/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: 'Bearer ' + token,
        ...(body && { 'content-type': binary ? 'application/gzip' : 'application/json' }),
      },
      body: binary ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (phase === 'find' && r.status === 404) return
    if (phase === 'create' && r.status === 409) return
    if (!r.ok) fail(phase, r.status)
    if (!binary && r.status !== 204) return r.json()
  }

  const lookup = () => api('find', 'v2/sandboxes/' + name)
  let owner = await lookup()
  if (join && owner?.session?.status !== 'running') return null
  let boot = false
  if (!owner) {
    owner = await api('create', 'v4/sandboxes', {
      name,
      region: 'sfo1',
      ports: [PORT],
      resources: { vcpus: 1 },
      timeout: LEASE,
      persistent: false,
      networkPolicy: { mode: 'deny-all' },
    })
    boot = !!owner
  }
  // Naming is unique per project. The losing creator finds the winner
  // instead of provisioning another owner or returning a second invite.
  for (let attempt = 0; attempt < 24 && (!owner || owner.session?.status !== 'running'); attempt++) {
    await wait(200)
    owner = await lookup()
  }
  const url = owner?.routes?.find((r) => r.port === PORT)?.url
  if (!url || !/^https:\/\/[a-z0-9.-]+\.vercel\.run\/?$/i.test(url)) fail('route')
  const host = new URL(url)
  const endpoint = 'wss://' + host.host
  if (join) return endpoint
  const { id, startedAt, timeout } = owner.session
  const session = 'v2/sandboxes/sessions/' + id
  // A new room must have its full lifetime available even on a warm host.
  const remaining = startedAt + timeout - Date.now()
  if (!Number.isFinite(remaining)) fail('lease')
  if (remaining < 36 * 60_000)
    await api('extend', session + '/extend-timeout', { duration: LEASE - remaining })
  const start = async () => {
    await api('files', session + '/fs/write', Buffer.from(archive, 'base64'), true)
    await api('start', session + '/cmd', {
      command: 'node',
      args: ['arena.cjs'],
      env: { GP_ALLOWED_ORIGIN: origin, GP_ROOM_WINDOW: window },
      wait: false,
    })
  }
  if (boot) await start()
  for (let attempt = 0; attempt < 20; attempt++) {
    const health = await request(new URL('/health', host), { signal: AbortSignal.timeout(800) }).catch(
      () => null,
    )
    if (health?.ok && (await health.text()) === 'git.gp') return endpoint
    // A previous invocation may have stopped before starting the server.
    // Only one process can bind the port. No user-controlled arguments.
    if (!boot && attempt === 9) await start()
    await wait(160)
  }
  fail('health')
}
