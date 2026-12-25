// The build, discovery function and both socket handlers must agree on
// the same set of origins. Never derive a Sandbox allowlist from a request.
const production = ['https://www.git.gp', 'https://git-gp.vercel.app']

export function arenaOrigins(env) {
  if (env.VITE_ROOM_URL) return []
  if (env.VERCEL_ENV === 'production') {
    const primary = 'https://' + env.VERCEL_PROJECT_PRODUCTION_URL
    return production.includes(primary) || primary === 'https://git.gp' ? production : []
  }
  if (env.VERCEL_ENV === 'preview' && env.GP_PREVIEW_RACES === '1' && env.VERCEL_URL)
    return ['https://' + env.VERCEL_URL]
  return []
}

export function acceptsDiscovery({ method, headers }, origins) {
  return (
    method === 'POST' &&
    origins.includes(headers.origin) &&
    headers.origin === 'https://' + headers.host &&
    headers['x-gp-rooms'] === '1' &&
    (!headers['sec-fetch-site'] || headers['sec-fetch-site'] === 'same-origin')
  )
}

export function acceptsSocket({ origin, host }, allowed = process.env.GP_ALLOWED_ORIGIN) {
  if (!origin) return false
  if (allowed) return allowed.split(',').includes(origin)
  return !!host && (origin === 'https://' + host || origin === 'http://' + host)
}
