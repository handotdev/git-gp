// Decode the deliverables, including their final frame. Compare tiny RGB
// samples across the join so that compression noise is not a false failure.
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { feature, runLength } from '../src/feature.ts'

const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const targets = {
  'media/git-gp.mp4': [1920, 1080, 30, 540],
  'media/git-gp-vertical.mp4': [1008, 1792, 30, 540],
  'media/git-gp-night.mp4': [1920, 1080, 30, 540],
  'public/sundaze.mp4': [960, 540, 30, 540],
  'media/git-gp-uncut.mp4': [1920, 1080, 60, runLength(feature.winner) * 60],
  'media/git-gp-keyboard.mp4': [1280, 720, 30, 0],
  'media/git-gp-start.mp4': [1280, 720, 30, 870],
}
const only = process.argv.slice(2)
for (const [file, [width, height, fps, expected]] of Object.entries(targets)) {
  if (only.length && !only.includes(file)) continue
  const short = expected === 540
  const [w, h] = width > height ? [64, 36] : [36, 64]
  const info = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-nostats',
      '-xerror',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-af',
      'ebur128=peak=true:framelog=verbose',
      '-f',
      'null',
      '-',
      '-map',
      '0:v:0',
      '-vf',
      'scale=' + w + ':' + h + ':flags=area',
      '-pix_fmt',
      'rgb24',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: 48 * 1024 * 1024 },
  )
  const log = info.stderr.toString()
  assert.equal(info.status, 0, log)
  const fmt = log.split('Stream mapping:')[0]
  assert.match(fmt, /Video: h264 .*yuv420p/)
  assert.match(fmt, /Audio: aac .*48000 Hz, stereo/)
  assert.ok(fmt.includes(width + 'x' + height) && fmt.includes(fps + ' fps'), fmt)
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(log)?.[1])
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(log)?.[1])
  const bytes = w * h * 3,
    data = info.stdout,
    frames = data.length / bytes
  const size = Math.round(statSync(file).size / 100000) / 10
  let difference = 0
  if (short) {
    for (let i = 0; i < bytes; i++) difference += Math.abs(data[i] - data[data.length - bytes + i])
    difference = Number((difference / bytes).toFixed(3))
  }
  console.log(
    file,
    width + 'x' + height,
    frames + ' frames',
    size + ' MB',
    lufs + ' LUFS',
    peak + ' dBTP',
    short ? 'loop mean error ' + difference + '/255' : '',
  )
  if (expected) assert.equal(frames, expected)
  else assert(frames > 2000 && frames < 3000)
  assert(peak < 0 && lufs > -24 && lufs < -10)
  if (short) assert(difference < 1.5)
}
