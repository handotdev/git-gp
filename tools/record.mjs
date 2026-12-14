// Slow machines may render below real time. A capture timestamp always
// corresponds to the same 120 Hz controls and camera as an interactive run.
import { browser, base } from './browser.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { feature, runLength } from '../src/feature.ts'
const mode = process.env.CUT || 'pilot'
const path = process.env.MOVIE || '.work/first'
await mkdir(dirname(path), { recursive: true })
const raw = process.env.RAW === '1'
const W = +(process.env.W || 960),
  H = +(process.env.H || 540),
  FPS = +(process.env.FPS || 12)
const start = +process.env.FROM || 0,
  end = +process.env.TO || (mode === 'cut' ? feature.short : runLength(feature.winner))
const browserInstance = await browser()
const server = new WebSocketServer({
  host: '127.0.0.1',
  port: 0,
  maxPayload: Math.max(6000000, W * H * 4),
  verifyClient: (info) => info.origin === new URL(base).origin,
})
await once(server, 'listening')
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const source = raw
  ? ['-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', W + 'x' + H]
  : ['-f', 'image2pipe', '-vcodec', 'mjpeg']
const ff = spawn(
  ffmpeg,
  [
    '-loglevel',
    'error',
    '-y',
    ...source,
    '-framerate',
    String(FPS),
    '-i',
    'pipe:0',
    '-vf',
    'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_range',
    'tv',
    '-vcodec',
    'libx264',
    '-crf',
    process.env.CRF || '19',
    '-threads',
    '6',
    '-movflags',
    '+faststart',
    path + '.mp4',
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
)
const closed = once(ff, 'close')
let frames = 0
server.on('connection', (socket) =>
  socket.on('message', (data) => {
    frames++
    const ack = () => socket.send('ok')
    if (ff.stdin.write(data)) ack()
    else ff.stdin.once('drain', ack)
  }),
)
try {
  const page = await browserInstance.newPage({ viewport: { width: W, height: H } })
  page.on('pageerror', (e) => console.error('Page', e))
  page.on('console', (m) => console.log(m.text().slice(0, 800)))
  await page.goto(base)
  await page.waitForFunction(() => !!window.gp)
  const trace = await page.evaluate(
    async ({ w, h, fps, start, end, mode, port, raw }) => {
      const gp = window.gp
      gp.freeze()
      await gp.assets
      let render
      if (mode !== 'pilot') {
        document.querySelector('#ui').replaceChildren()
        const { createCut } = await import('/src/shoot.ts')
        render = (await createCut(mode)).init(gp.world, w, h)
      }
      const ws = new WebSocket('ws://127.0.0.1:' + port)
      await new Promise((resolve, reject) => {
        ws.onopen = resolve
        ws.onerror = reject
      })
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d', { alpha: false, willReadFrequently: raw })
      const count = Math.round((end - start) * fps),
        trace = []
      for (let i = 0; i < count; i++) {
        const t = start + i / fps
        const car = render ? render(t) : (gp.scene(t), gp.car)
        g.drawImage(document.querySelector('#screen'), 0, 0, w, h)
        g.drawImage(document.querySelector('#hud'), 0, 0, w, h)
        trace.push([i, t, ...['s', 'u', 'v', 'turn', 'slip', 'boost', 'hit', 'finish'].map((k) => car[k])])
        const blob = raw
          ? g.getImageData(0, 0, w, h).data.buffer
          : await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.971))
        await new Promise((resolve, reject) => {
          ws.onmessage = resolve
          ws.onerror = reject
          ws.send(blob)
        })
        if (i % (fps * 5) === 0) console.log('Seconds ' + t + ' • ' + car.s.toFixed(0) + ' m')
      }
      ws.close()
      return trace
    },
    { w: W, h: H, fps: FPS, start, end, mode, raw, port: server.address().port },
  )
  ff.stdin.end()
  await writeFile(path + '.json', JSON.stringify(trace))
  const [result] = await closed
  if (result || frames !== trace.length) throw Error('Frame count mismatch or encode error')
  console.log('Saved', path, frames, W, H, FPS)
} finally {
  ff.stdin.end()
  server.close()
  await browserInstance.close()
}
