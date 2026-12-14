import http from 'node:http'
import { installRooms } from '../server/rooms.mjs'
const server = http.createServer((_, res) => res.writeHead(426).end('WebSocket required'))
installRooms(server)
export default server
