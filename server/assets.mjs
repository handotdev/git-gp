import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { resolve, extname } from 'node:path'
import { profileName } from '../src/conditions.ts'
import { isInvitePath } from '../src/cards.ts'

const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
}

// The fallback movie must be seekable even without WebGL. Ignore unknown
// units and multipart requests. An unsatisfiable single range returns 416.
export function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header || '')
  if (!m || (!m[1] && !m[2])) return
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
  if (start >= size || start > end) return false
  return { start, end }
}

export async function assets(req, res, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  if (isInvitePath(path)) path = '/invite.html'
  else if (path === '/' || profileName(path)) path = '/index.html'
  const file = resolve('dist', '.' + path)
  if (!file.startsWith(resolve('dist') + '/')) return res.writeHead(404).end('Not found')
  let fd
  try {
    fd = await open(file, 'r')
    const stat = await fd.stat()
    if (!stat.isFile()) return res.writeHead(404).end('Not found')
    const range = !req.headers['if-range'] ? byteRange(req.headers.range, stat.size) : undefined
    res.setHeader('Accept-Ranges', 'bytes')
    if (range === false) return res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end()
    if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    if (range) res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + stat.size)
    res.writeHead(range ? 206 : 200, {
      'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Content-Length': range ? range.end - range.start + 1 : stat.size,
    })
    if (req.method === 'HEAD') return res.end()
    await pipeline(fd.createReadStream({ ...range, autoClose: false }), res)
  } catch {
    if (!res.headersSent) res.writeHead(404).end('Not found')
    else res.destroy()
  } finally {
    await fd?.close().catch(() => {})
  }
}
