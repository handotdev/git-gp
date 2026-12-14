// Offline capture of the same Web Audio graph used by the game.
// No system audio recording, no platform-specific audio drivers.
import { browser, base } from './browser.mjs'
import { writeFile, mkdir, open } from 'node:fs/promises'
import { dirname } from 'node:path'
import assert from 'node:assert/strict'
import { feature, runLength } from '../src/feature.ts'
const args = {
  duration: +process.env.TO || (process.env.CUT === 'run' ? runLength(feature.winner) : feature.short),
  start: +process.env.FROM || 0,
  music: process.env.MUSIC !== '0',
  mode: process.env.CUT || 'pilot',
}
const path = (process.env.MOVIE || '.work/sound') + '.wav',
  errors = []
export async function audio(p, params, output) {
  await mkdir(dirname(output), { recursive: true })
  const rate = 48000
  const metrics = await p.evaluate(
    async ({ params, rate }) => {
      const { Synth } = await import('/src/sound.ts')
      const { Recorder } = await import('/src/replay.ts')
      const { pilot } = await import('/src/drive.ts')
      const { proofGrid } = await import('/src/feature.ts')
      const { GO, gridPhase } = await import('/src/grid.ts')
      const { duration, start, music, mode } = params
      let t = window.gp.track
      const len = Math.round((duration - start) * rate)
      const ctx = new OfflineAudioContext(2, len, rate)
      const motor = new Synth(ctx),
        driver = new Recorder(t),
        c = driver.car
      let source, scoreLevel
      if (mode !== 'pilot') {
        const { createCut } = await import('/src/shoot.ts')
        source = await createCut(mode)
        t = source.track
        if (mode === 'cut' && music) {
          const mix = await import('/src/reelScore.ts')
          mix.score(motor, t, source.get, start)
          scoreLevel = mix.scoreLevel
        }
      }
      for (let i = 0; i < (duration - start) * 60; i++) {
        const ts = i / 60,
          now = start + ts
        let frame
        if (source) frame = source.get(now)
        else {
          while (c.ticks < Math.round((now - proofGrid) * 120) && !c.finish) driver.step(pilot(c, t))
          frame = {
            intro: gridPhase(now, proofGrid),
            outro: c.finish ? Math.max(0, now - proofGrid - c.ticks / 120) : 0,
            c,
          }
        }
        motor.update(
          {
            intro: frame.intro,
            outro: frame.outro,
            t,
            c: frame.c,
            on: now < duration - 0.173,
            music,
            warmup: mode !== 'cut' && frame.intro < GO ? { seconds: now, throttle: false } : undefined,
            score: scoreLevel?.(now),
          },
          ts,
        )
      }
      const buffer = await ctx.startRendering(),
        L = buffer.getChannelData(0),
        R = buffer.getChannelData(1)
      let sum = 0,
        peak = 0,
        clipped = 0
      for (let i = 0; i < len; i++) {
        peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
        sum += L[i] ** 2 + R[i] ** 2
        if (Math.abs(L[i]) >= 1 || Math.abs(R[i]) >= 1) clipped++
      }
      const db = (g) => +(20 * Math.log10(g)).toFixed(2)
      window.audioCapture = { L, R }
      return { len, rate, peak: db(peak), rms: db(Math.sqrt(sum / len / 2)), clipped }
    },
    { params, rate },
  )
  assert(Number.isFinite(metrics.rms) && metrics.rms > -50 && metrics.clipped === 0)
  const header = Buffer.alloc(44),
    bytes = metrics.len * 4
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + bytes, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(2, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 4, 28)
  header.writeUInt16LE(4, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(bytes, 40)
  const f = await open(output, 'w')
  try {
    await f.write(header)
    for (let pos = 0; pos < metrics.len; pos += 131072) {
      const chunk = await p.evaluate((pos) => {
        const { L, R } = window.audioCapture
        const pcm = new Int16Array(Math.min(L.length - pos, 131072) * 2)
        for (let i = 0; i < pcm.length / 2; i++) {
          pcm[2 * i] = Math.round(L[pos + i] * 32767)
          pcm[2 * i + 1] = Math.round(R[pos + i] * 32767)
        }
        const bytes = new Uint8Array(pcm.buffer)
        let text = ''
        for (let i = 0; i < bytes.length; i += 8192)
          text += String.fromCharCode(...bytes.subarray(i, i + 8192))
        return btoa(text)
      }, pos)
      await f.write(Buffer.from(chunk, 'base64'))
    }
  } finally {
    await f.close()
  }
  console.log(output, metrics)
}
if (process.argv[1].endsWith('/audio.mjs')) {
  const b = await browser()
  try {
    const p = await b.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(base)
    await p.waitForFunction(() => !!window.gp)
    await p.evaluate(async () => {
      window.gp.freeze()
      await window.gp.assets
    })
    await audio(p, args, path)
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
}
