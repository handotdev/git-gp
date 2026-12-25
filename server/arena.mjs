// Single process per allocation window. Only public game origins and
// this compiled server enter the VM. No filesystem or outbound access needed.
import http from 'node:http'
import { installRaces } from './races.mjs'
import { installRooms } from './rooms.mjs'
const origins = process.env.GP_ALLOWED_ORIGIN?.split(',')
if (!origins?.every((origin) => origin.startsWith('https://') && new URL(origin).origin === origin))
  throw Error('Missing game origin')
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' }).end('git.gp')
  } else res.writeHead(404).end()
})
installRooms(server, installRaces(server))
server.listen(4267, '0.0.0.0')
