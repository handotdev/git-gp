import { getVercelOidcTokenSync } from '@vercel/oidc'
import archive from '../server/compiled-arena.mjs'
import { provision, routingWindow } from '../server/preview.mjs'

// The immutable deployment URL is the only client origin. No inputs,
// credentials, room IDs, commands or destinations come from this request.
const starting = new Map()
export default async function handler(req, res) {
  const { VERCEL_ENV, VERCEL_URL, VERCEL_DEPLOYMENT_ID, GP_PREVIEW_RACES } = process.env
  res.setHeader('Cache-Control', 'private, no-store')
  if (
    !archive ||
    GP_PREVIEW_RACES !== '1' ||
    VERCEL_ENV !== 'preview' ||
    !VERCEL_URL ||
    !VERCEL_DEPLOYMENT_ID
  )
    return res.writeHead(404).end()
  const origin = 'https://' + VERCEL_URL
  if (
    req.method !== 'POST' ||
    req.headers.host !== VERCEL_URL ||
    req.headers.origin !== origin ||
    req.headers['x-gp-rooms'] !== '1' ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
  )
    return res.writeHead(403).end()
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
          origin,
          deployment: VERCEL_DEPLOYMENT_ID,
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
