import { installRaces } from './races.mjs'
import { installRooms } from './rooms.mjs'
import { calendarAPI } from './calendar.mjs'
import http from 'node:http'
import { assets } from './assets.mjs'
const port = Number(process.env.PORT || 4267),
  host = process.env.HOST || '127.0.0.1'
const dev = process.argv.includes('--dev')
const vite = dev
  ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: false } })
  : null
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  let url
  try {
    url = new URL(req.url, 'http://localhost')
  } catch {
    return res.writeHead(400).end('Invalid URL')
  }
  if (url.pathname === '/api/calendar') return calendarAPI(req, res)
  if (url.pathname === '/api/record') {
    try {
      const { recordAPI } = await import('./records.mjs')
      return await recordAPI(req, res)
    } catch {
      return res.writeHead(503).end('Records unavailable')
    }
  }
  if (url.pathname === '/api/room' || url.pathname === '/api/race')
    return res.writeHead(426, { Upgrade: 'websocket' }).end('WebSocket required')
  if (url.pathname.startsWith('/api/')) return res.writeHead(404).end('Not found')
  if (vite) return vite.middlewares(req, res)
  return assets(req, res, url.pathname)
})
installRooms(server, installRaces(server))
server.listen(port, host, () => console.log('git.gp  http://' + host + ':' + port))
