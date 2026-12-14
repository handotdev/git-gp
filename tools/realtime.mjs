// A full wall-clock playtest. The controller reads telemetry at 20 Hz and
// sends ordinary physical key events. The render loop and clock stay live.
// Record only the two game canvases and the game's own compressor output.
import { browser, base } from './browser.mjs'
import { createWriteStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { setTimeout as delay } from 'node:timers/promises'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { pilot } from '../src/drive.ts'
import { pack, Replay } from '../src/replay.ts'
const root = process.env.MOVIE || '.work/keyboard-drive'
const reversing = process.argv.includes('reverse')
const driftKey = reversing ? 'ShiftRight' : 'ShiftLeft'
console.log('Drifting with', driftKey)
await mkdir('.work', { recursive: true })
const stream = createWriteStream(root + '.webm')
const b = await browser(),
  errors = []
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' })
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  await p.exposeFunction('writeFrameBytes', async (text) => {
    if (!stream.write(Buffer.from(text, 'base64'))) await once(stream, 'drain')
  })
  await p.goto(base + (reversing ? '/' : '/?example=1'))
  await p.waitForFunction((view) => window.gp?.view === view, reversing ? 'home' : 'ready')
  await p.evaluate(async () => {
    await gp.assets
    const create = AudioContext.prototype.createDynamicsCompressor
    AudioContext.prototype.createDynamicsCompressor = function () {
      const comp = create.call(this)
      const tap = this.createMediaStreamDestination()
      comp.connect(tap)
      window.outputAudio = tap.stream
      return comp
    }
  })
  if (reversing) {
    await p.click('.home .toggle')
    await p.click('[data-do=options]')
    await p.check('#sound')
    await p.click('[data-do=close]')
  } else await p.click('[data-do=sound]')
  await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1280
    c.height = 720
    const g = c.getContext('2d', { alpha: false })
    const screen = document.querySelector('#screen'),
      hud = document.querySelector('#hud')
    const signal = c.captureStream(30)
    signal.addTrack(window.outputAudio.getAudioTracks()[0])
    const video = new MediaRecorder(signal, {
      mimeType: 'video/webm;codecs=vp9,opus',
      videoBitsPerSecond: 9800000,
      audioBitsPerSecond: 160000,
    })
    let writes = Promise.resolve()
    video.ondataavailable = (e) => {
      writes = writes.then(async () => {
        const text = await new Promise((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result.slice(reader.result.lastIndexOf(',') + 1))
          reader.readAsDataURL(e.data)
        })
        await window.writeFrameBytes(text)
      })
    }
    let active = false,
      frames = 0,
      mirrorFrames = 0,
      slowestAt = 0,
      slowestDrive = 0,
      last = performance.now(),
      max = 0,
      slow = 0
    function capture(now) {
      if (!active && gp.view === 'race') {
        active = true
        video.start(1000)
        last = now
      }
      if (active) {
        if (gp.view === 'podium') {
          video.stop()
          return
        }
        // Match the page reveal and the CSS size even if auto quality
        // lowers the resolution of the 3D canvas halfway through a lap.
        g.fillStyle = '#fcfcf9'
        g.fillRect(0, 0, c.width, c.height)
        g.globalAlpha = Number(screen.style.opacity || 1)
        g.drawImage(screen, 0, 0, c.width, c.height)
        g.globalAlpha = 1
        g.drawImage(hud, 0, 0, c.width, c.height)
        if (now - last > max) {
          max = now - last
          slowestAt = frames
        }
        if (gp.car.ticks > 0 && !gp.car.finish) slowestDrive = Math.max(slowestDrive, now - last)
        if (now - last > 34) slow++
        frames++
        if (gp.world.rearView) mirrorFrames++
        last = now
      }
      requestAnimationFrame(capture)
    }
    // Home sleeps until the race starts. Register behind the renderer so
    // the WebGL drawing buffer is read before the browser discards it.
    window.startCapture = () => requestAnimationFrame(capture)
    window.shootDone = new Promise((resolve) => {
      video.onstop = async () => {
        await writes
        resolve({ frames, max, slow, mirrorFrames, slowestAt, slowestDrive })
      }
    })
  })
  const start = performance.now(),
    t = course(demo())
  const kb = p.keyboard
  if (!reversing) await kb.down('w')
  await p.click(reversing ? '[data-do=example]' : '[data-do=start]')
  await p.waitForFunction(() => gp.view === 'race')
  await p.evaluate(() => window.startCapture())
  await p.waitForFunction(() => gp.intro > 4)
  if (reversing) await kb.down('ArrowDown')
  await p.waitForFunction(() => gp.car.ticks > 0)
  console.log('Lights out', ((performance.now() - start) / 1000).toFixed(3), 's')
  if (reversing) {
    await p.waitForFunction(() => gp.car.s === -36 && gp.car.v === 0)
    await delay(410)
    await kb.up('ArrowDown')
    await kb.down('ArrowUp')
    await p.waitForFunction(() => gp.car.s > 121)
    await kb.up('ArrowUp')
    await kb.down('ArrowDown')
    await p.waitForFunction(() => gp.car.v < -10)
    const station = await p.evaluate(() => gp.car.s)
    await kb.down('ArrowRight')
    await delay(550)
    await kb.up('ArrowRight')
    await delay(700)
    await kb.up('ArrowDown')
    await kb.down('w')
    const before = await p.evaluate(() => gp.car.s)
    assert(before < station - 9)
    console.log('Reversed to the grid limit, drove forward, then reversed from', station, 'to', before)
  }
  let turn = 0,
    braking = false,
    onboard = false,
    checking = false,
    changes = 0
  const key = (i) => (i > 0 ? 'd' : 'a')
  const readings = []
  while (performance.now() - start < 130000) {
    const car = await p.evaluate(() => gp.car)
    if (car.finish) break
    const cmd = pilot(car, t)
    const next = Math.abs(cmd.turn) > 0.431 ? Math.sign(cmd.turn) : 0
    if (cmd.brake !== braking) {
      if (cmd.brake) await kb.down('s')
      else await kb.up('s')
      braking = cmd.brake
    }
    if (turn !== next) {
      if (turn) await kb.up(key(turn))
      if (!next) await kb.up(driftKey)
      if (next) {
        await kb.down(key(next))
        if (!turn) await kb.down(driftKey)
      }
      turn = next
      changes++
    }
    const bay = t.crossings[0]
    const cockpit = car.s > bay.s - 175 && car.s < bay.end + 243
    if (cockpit !== onboard) {
      await kb.press('v')
      onboard = cockpit
    }
    // Glance at the rival midway across the bridge, then return to
    // the turn cue in time for the braking point on the far shore.
    const mirror = !reversing && car.s > bay.s + 40 && car.s < bay.end - 145
    if (mirror !== checking) {
      if (mirror) await kb.down('b')
      else await kb.up('b')
      checking = mirror
    }
    readings.push([
      Math.round(performance.now() - start),
      car.ticks,
      car.s,
      turn,
      car.hits,
      car.boosts,
      car.v,
      braking,
    ])
    if (readings.length % 370 === 0)
      console.log(
        Math.round(car.s) + ' m',
        Math.round(car.v * 3.6) + ' km/h',
        car.hits + ' hits',
        car.boosts + ' boosts',
      )
    await delay(48)
  }
  await kb.up('w')
  if (braking) await kb.up('s')
  await p.waitForFunction(() => gp.view === 'podium')
  const { recording, cup } = await p.evaluate(async () => ({
    recording: await window.shootDone,
    cup: gp.cup,
  }))
  const result = new Replay(t, reversing ? cup.a[0] : cup.b[0])
  if (reversing) assert.equal(cup.a[0].reverse, true)
  console.log('Written bytes:', stream.bytesWritten)
  console.log(recording, 'changes', changes, 'real seconds', (performance.now() - start) / 1000)
  console.log(
    'Verified',
    result.result.finish,
    reversing ? 'with reverse' : 'vs ' + cup.a[0].ms,
    result.result.hits + ' hits',
    result.result.boosts + ' boosts',
    Math.round(result.result.peak * 3.6) + ' km/h',
  )
  // These are genuine keyboard events, but the driver is automated.
  // Keep the attribution on the save even if it becomes a solo challenge.
  const captured = reversing ? cup.a[0] : cup.b[0]
  captured.demo = true
  if (reversing) cup.demo = true
  await writeFile(root + '.gp', pack(cup))
  await writeFile(root + '.json', JSON.stringify(readings))
  await p.screenshot({ path: root + '.jpg', animations: 'disabled' })
  assert(stream.bytesWritten > 2e6)
  assert(recording.mirrorFrames > 30)
  assert.deepEqual(errors, [])
} finally {
  stream.end()
  await b.close()
}
