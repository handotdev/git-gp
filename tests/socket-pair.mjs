import http from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { setTimeout as sleep } from 'node:timers/promises'
import { installRaces } from '../server/races.mjs'
import { CHECK_LIGHTS, PROTOCOL } from '../src/race.ts'

// The transport and the client streams are real. Only the injected authority
// clock advances in larger steps, so expiry and long races need no sleep.
export async function fixture(t, config = {}) {
  const server = http.createServer()
  let clock = 1000
  const traces = []
  const service = installRaces(server, { now: () => clock, trace: (data) => traces.push(data), ...config })
  server.on('upgrade', service.upgrade)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const list = []
  t.after(async () => {
    for (const s of list) s.terminate()
    for (const s of service.bus.clients) s.terminate()
    await new Promise((resolve) => server.close(resolve))
  })
  const open = async (msg, site = 'http://' + host) => {
    const s = new WebSocket('ws://' + host + '/api/race', { origin: site })
    list.push(s)
    const messages = []
    s.on('message', (data) => messages.push(JSON.parse(data)))
    await once(s, 'open')
    s.on('error', () => {})
    const send = (m) => s.send(typeof m === 'string' ? m : JSON.stringify(m))
    const get = async (type, check = () => true) => {
      for (let i = 0; i < 350; i++) {
        const index = messages.findIndex((m) => m.t === type && check(m))
        if (index >= 0) return messages.splice(index, 1)[0]
        await sleep(3)
      }
      throw Error(
        'Missing ' +
          type +
          ' in ' +
          messages
            .slice(-10)
            .map((m) => m.t)
            .join(','),
      )
    }
    if (msg) send({ v: PROTOCOL, ...msg })
    return { s, get, send, messages }
  }
  async function enter(fields) {
    const p = await open(fields)
    p.seat = await p.get('seat')
    return p
  }
  const pair = async (date = null) => {
    const a = await enter({ t: 'create', date })
    const b = await enter({ t: 'join', id: a.seat.id })
    return [a, b]
  }
  const ready = async (p, r = 0) => {
    for (const t of ['prepared', 'ready']) p.send({ t, tag: p.seat.tag, r })
    const state = await p.get('status', (m) => m.r === r && m.ready[p.seat.seat])
    if (state.phase === 'grid') p.messages.unshift(state)
  }
  const advance = async (ms) => {
    clock += ms
    service.pump()
    await sleep(1)
  }
  async function driveTo(n, players, r = 0, controls = () => [23, 23]) {
    const room = service.pool.get(players[0].seat.id)
    while (room.a.match.tick < n && room.phase !== 'result') {
      const offset = room.a.match.tick
      const codes = controls(offset)
      for (const [i, p] of players.entries()) {
        if (p.s.readyState === 1) {
          p.send({ t: 'i', r, commands: [[room.a.seq(i) + 1, offset + 1, codes[i]]] })
          p.send({ t: 'ping', stamp: offset })
        }
      }
      await Promise.all(
        players.filter((p) => p.s.readyState === 1).map((p) => p.get('pong', (m) => m.stamp === offset)),
      )
      await advance(200)
    }
  }
  async function light(players, grid) {
    await advance(grid.launch - clock - CHECK_LIGHTS)
    for (const p of players) p.send({ t: 'lit', r: grid.r })
    await Promise.all(
      players.map((p) => p.get('status', (m) => m.phase === 'grid' && m.r === grid.r && m.armed)),
    )
    await advance(grid.launch - clock)
  }
  async function start(players, r = 0) {
    await Promise.all(players.map((p) => ready(p, r)))
    const grid = await players[0].get('status', (m) => m.r === r && m.phase === 'grid')
    for (let i = 0; i < 2; i++) {
      await advance((grid.launch - clock) / 2)
      for (const p of players) {
        p.send({ t: 'ping', stamp: i })
        await p.get('pong', (m) => m.stamp === i)
      }
    }
    await light(players, grid)
    return grid
  }
  return { open, enter, ready, pair, advance, light, start, driveTo, service, traces, time: () => clock }
}
