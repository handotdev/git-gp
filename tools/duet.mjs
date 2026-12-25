// Record the real game canvases and the host's own Web Audio bus. This
// helper is outside the deployment. It never opens a microphone, captures
// an invite, changes time, or reads the private development object.
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import assert from 'node:assert/strict'

export async function recorder(p, index, folder) {
  const stream = createWriteStream(folder + '/seat-' + index + '.webm', { mode: 0o600 })
  await p.exposeFunction('saveFilmChunk', async (text) => {
    if (!stream.write(Buffer.from(text, 'base64'))) await once(stream, 'drain')
  })
  if (!index)
    await p.addInitScript(() => {
      // Capture cue times without reading private game data. The dry
      // 2860 Hz attack is shared with the delayed-impact browser test.
      window.duetCues = []
      const set = AudioParam.prototype.setValueAtTime
      AudioParam.prototype.setValueAtTime = function (hz, at) {
        if (hz === 2860) window.duetCues.push(performance.timeOrigin + performance.now())
        return set.call(this, hz, at)
      }
      const create = AudioContext.prototype.createDynamicsCompressor
      AudioContext.prototype.createDynamicsCompressor = function () {
        const comp = create.call(this)
        const tap = this.createMediaStreamDestination()
        comp.connect(tap)
        window.capturedTrack = tap.stream.getAudioTracks()[0]
        return comp
      }
    })
  return {
    async start() {
      await p.evaluate((withSound) => {
        const screen = document.getElementById('screen')
        const hud = document.getElementById('hud')
        const canvas = document.createElement('canvas')
        const width = (canvas.width = innerWidth),
          height = (canvas.height = innerHeight)
        const ctx = canvas.getContext('2d', { alpha: false })
        const output = canvas.captureStream(60)
        if (withSound) output.addTrack(window.capturedTrack)
        const codec = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].find((t) =>
          MediaRecorder.isTypeSupported(t),
        )
        const video = new MediaRecorder(output, {
          mimeType: codec,
          videoBitsPerSecond: 12000000,
          audioBitsPerSecond: 160000,
        })
        let writes = Promise.resolve(),
          active = true,
          frames = 0,
          first,
          prev = 0,
          worst = 0,
          threeCount = 0
        const data = []
        video.ondataavailable = (e) => {
          writes = writes.then(async () => {
            const text = await new Promise((resolve) => {
              const reader = new FileReader()
              reader.onload = () => resolve(reader.result.slice(reader.result.lastIndexOf(',') + 1))
              reader.readAsDataURL(e.data)
            })
            await window.saveFilmChunk(text)
          })
        }
        window.filmFinished = new Promise((resolve) => {
          video.onstop = async () => {
            await writes
            for (const track of output.getVideoTracks()) track.stop()
            resolve({
              width,
              height,
              frames,
              first,
              go: window.lamps[0],
              worst,
              threeCount,
              frameMs: data,
              withSound,
              cueMs: window.duetCues?.map((t) => +(t - window.lamps[0]).toFixed(2)),
            })
          }
        })
        function draw(now) {
          if (!active) return
          if (document.querySelector('dialog[data-page=result]')) {
            window.finishFilm()
            return
          }
          if (!first) {
            video.start(900)
            first = performance.timeOrigin + performance.now()
          }
          const d = now - prev
          if (prev) {
            if (d > 49) threeCount++
            if (d > worst) worst = d
          }
          frames++
          prev = now
          data.push(+(performance.timeOrigin + performance.now() - first).toFixed(2))
          ctx.fillStyle = '#fcfcf9'
          ctx.fillRect(0, 0, width, height)
          ctx.globalAlpha = Number(screen.style.opacity || 1)
          ctx.drawImage(screen, 0, 0, width, height)
          ctx.globalAlpha = 1
          ctx.drawImage(hud, 0, 0, width, height)
          requestAnimationFrame(draw)
        }
        window.finishFilm = () => {
          if (active) video.stop()
          active = false
          return window.filmFinished
        }
        requestAnimationFrame(draw)
      }, index === 0)
    },
    async stop() {
      const meta = await p.evaluate(() => window.finishFilm())
      stream.end()
      await once(stream, 'finish')
      assert(meta.go > meta.first && meta.frames > 30)
      return meta
    },
  }
}
export async function soundOn(a) {
  await a.click('.home .toggle')
  await a.click('[data-do=options]:visible')
  await a.check('#sound')
  await a.uncheck('#music')
  await a.click('[data-do=close]')
}
