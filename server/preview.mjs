import { setTimeout as wait } from 'node:timers/promises'

// A preview is allowed one named, one-core sandbox shared across all
// invocations. The public URL maps to its single node process. Reuse it
// while warm, even if two browsers hit different serverless instances.
const LEASE = 40 * 60_000
const PORT = 4267
function fail(phase, status) {
  throw Object.assign(Error('Room service unavailable'), { phase, status })
}

export async function provision({ origin, deployment, token, archive }, request = fetch) {
  const name = 'gp-race-' + deployment.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase()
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

  const lookup = () => api('find', 'v2/sandboxes/' + name + '?resume=true')
  let owner = await lookup()
  let boot = owner?.resumed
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
    if (owner?.resumed) boot = true
  }
  const url = owner?.routes?.find((r) => r.port === PORT)?.url
  if (!url || !/^https:\/\/[a-z0-9.-]+\.vercel\.run\/?$/i.test(url)) fail('route')
  const { id, startedAt, timeout } = owner.session
  const session = 'v2/sandboxes/sessions/' + id
  // A new room must have its full lifetime available even on a warm host.
  const remaining = startedAt + timeout - Date.now()
  if (remaining < 36 * 60_000)
    await api('extend', session + '/extend-timeout', { duration: LEASE - remaining })
  const start = async () => {
    await api('files', session + '/fs/write', Buffer.from(archive, 'base64'), true)
    await api('start', session + '/cmd', {
      command: 'node',
      args: ['arena.cjs'],
      env: { GP_ALLOWED_ORIGIN: origin },
      wait: false,
    })
  }
  if (boot) await start()
  const host = new URL(url)
  for (let attempt = 0; attempt < 20; attempt++) {
    const health = await request(new URL('/health', host), { signal: AbortSignal.timeout(800) }).catch(
      () => null,
    )
    if (health?.ok && (await health.text()) === 'git.gp') return 'wss://' + host.host
    // A previous invocation may have stopped before starting the server.
    // Only one process can bind the port. No user-controlled arguments.
    if (!boot && attempt === 9) await start()
    await wait(160)
  }
  fail('health')
}
