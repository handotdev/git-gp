// A/B playback of a single identical drift input against the right
// wall, one physics tick per frame. Only the contact model changes.
import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
const b = await browser(),
  errors = []
const root = process.env.OUT || 'media'
await mkdir(root, { recursive: true })
const ff = spawn(
  process.env.FFMPEG || 'ffmpeg',
  [
    '-v',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-framerate',
    '30',
    '-i',
    'pipe:0',
    '-vf',
    'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-vcodec',
    'libx264',
    '-crf',
    '16',
    '-threads',
    '4',
    '-movflags',
    '+faststart',
    root + '/git-gp-impact.mp4',
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
)
const done = once(ff, 'exit')
try {
  const p = await b.newPage({ viewport: { width: 800, height: 726 }, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(base)
  await p.waitForFunction(() => window.gp?.view === 'home')
  await p.evaluate(async () => {
    await gp.assets
    gp.freeze()
  })
  await p.click('[data-do="example"]')
  await p.waitForFunction(() => gp.view === 'race')
  const report = await p.evaluate(async () => {
    const { bodyYaw, start, tick, idle, HANDLING } = await import('/src/drive.ts')
    const { track, world } = gp
    const cameras = [3, HANDLING].map((handling) => {
      const c = start(),
        states = [{ ...c }]
      let impact,
        largest = 0,
        jump
      while (c.ticks < 760) {
        const turning = c.ticks >= 530 && c.ticks < 626
        const yaw = bodyYaw(c)
        tick(c, track, { ...idle(), gas: true, turn: +turning, drift: turning }, handling)
        states.push({ ...c })
        const delta = Math.abs(((bodyYaw(c) - yaw) * 180) / Math.PI)
        largest = Math.max(largest, delta)
        if (!impact && c.hits > 0) {
          impact = c.ticks
          jump = delta
        }
      }
      return { states, impact, largest, jump }
    })
    await document.fonts.ready
    const output = document.createElement('canvas')
    output.width = 1600
    output.height = 900
    const ctx = output.getContext('2d', { alpha: false })
    const label = (x, y, text, size, color, align = 'left', weight = 500) => {
      ctx.font = weight + ' ' + size + 'px "IBM Plex Mono", monospace'
      ctx.fillStyle = color
      ctx.textBaseline = 'middle'
      ctx.textAlign = align
      ctx.fillText(text, x, y)
    }
    const ink = '#072821',
      red = '#dd3c28',
      ivory = '#f7f5ea'
    window.testFrame = (n) => {
      ctx.fillStyle = ivory
      ctx.fillRect(0, 0, 1600, 900)
      const screen = document.querySelector('#screen')
      for (const [i, { states, impact, jump }] of cameras.entries()) {
        const c = states[n],
          x = 800 * i
        world.frame(c, 7.5, 0, false, undefined, (a) => states[a])
        ctx.drawImage(screen, x, 80, 800, 726)
        const head = i ? 'CURRENT' : 'PREVIOUS'
        label(x + 34, 40, head, 22, i ? ink : '#60766e')
        label(x + 766, 40, 'RAIL CONTACT   /   ¼ SPEED', 17, '#537067', 'right')
        label(x + 34, 851, String(Math.round(c.v * 3.6)) + ' KM/H', 24, ink)
        label(x + 216, 851, 'YAW  ' + ((bodyYaw(c) * 180) / Math.PI).toFixed(1) + '°', 22, ink)
        label(
          x + 766,
          851,
          n < impact ? 'APPROACH' : 'FIRST STEP   ' + jump.toFixed(2) + '°',
          20,
          n < impact ? '#60766e' : i ? ink : red,
          'right',
        )
      }
      ctx.fillStyle = ivory
      ctx.fillRect(798, 80, 4, 726)
      ctx.fillStyle = ink
      ctx.fillRect(799, 20, 1, 40)
      ctx.fillRect(799, 828, 1, 46)
      return output.toDataURL('image/jpeg', 0.974).split(',')[1]
    }
    return cameras.map(({ states, impact, largest, jump }) => ({
      impact,
      largest,
      jump,
      retained: states[impact].v / states[impact - 1].v,
    }))
  })
  console.log(report)
  assert(report[0].jump > 30 && report[1].jump < 1 && report[1].largest < 2)
  for (let n = 520; n < 730; n++) {
    const data = await p.evaluate((n) => window.testFrame(n), n)
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await once(ff.stdin, 'drain')
  }
  assert.deepEqual(errors, [])
} finally {
  ff.stdin.end()
  await b.close()
}
assert.equal((await done)[0], 0)
