import { getVercelOidcTokenSync } from '@vercel/oidc'
import archive from '../server/compiled-arena.mjs'
import { acceptsDiscovery, arenaOrigins } from '../server/hosting.mjs'
import { provision, routingWindow } from '../server/preview.mjs'

// One owner serves the trusted origins of a single deployment. No inputs,
// credentials, room IDs, commands or destinations come from this request.
const starting = new Map()
export default async function handler(req, res) {
  const deployment = process.env.VERCEL_DEPLOYMENT_ID
  const origins = arenaOrigins(process.env)
  res.setHeader('Cache-Control', 'private, no-store')
  if (!archive || !origins.length || !deployment) return res.writeHead(404).end()
  if (!acceptsDiscovery(req, origins)) return res.writeHead(403).end()
  const header = req.headers['x-gp-window']
  const window = routingWindow(header)
  if (!window) return res.writeHead(410).end()
  const join = header !== undefined
  const key = window + (join ? '.join' : '.host')
  try {
    if (!starting.has(key)) {
      starting.set(
        key,
        provision({
          origin: origins.join(','),
          deployment,
          token: getVercelOidcTokenSync(),
          archive,
          window,
          join,
        }).finally(() => starting.delete(key)),
      )
    }
    const endpoint = await starting.get(key)
    if (!endpoint) return res.writeHead(410).end()
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ endpoint }))
  } catch (error) {
    // Log the phase and HTTP code only. Never dump upstream messages.
    console.warn('Room service', error.phase || 'initialization', error.status || 0)
    res.writeHead(503).end('Room service unavailable.')
  }
}
