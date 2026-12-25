// Single process per preview deployment. Only a public build origin and
// this compiled server enter the VM. No filesystem or outbound access needed.
import http from 'node:http'
import { installRaces } from './races.mjs'
import { installRooms } from './rooms.mjs'
const origin = process.env.GP_ALLOWED_ORIGIN
if (!origin || new URL(origin).protocol !== 'https:') throw Error('Missing game origin')
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' }).end('git.gp')
  } else res.writeHead(404).end()
})
installRooms(server, installRaces(server))
server.listen(4267, '0.0.0.0')
