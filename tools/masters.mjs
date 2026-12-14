// FFmpeg reads a deterministic capture and the matching offline synth.
// Keep native 60 fps masters next to smaller, classically encoded H.264
// copies for sharing. Portrait is composed by the game before capture.
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { feature, proofGrid, runLength } from '../src/feature.ts'
import { Replay, unpack } from '../src/replay.ts'
import { course } from '../src/course.ts'
import { HZ } from '../src/drive.ts'
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const titles = {
  wide: 'Landscape',
  tall: 'Portrait',
  night: 'Night race',
  run: 'Uncut photo finish',
  keyboard: 'Live keyboard test',
  start: 'Lights out and reverse',
}
mkdirSync('media/masters', { recursive: true })
const transcode = (...args) =>
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
const metadata = (title) => [
  '-map_metadata',
  '-1',
  '-metadata',
  'title=git.gp / City sprint / ' + title,
  '-metadata',
  'comment=Demo calendar. Recorded in the WebGL game.',
  '-movflags',
  '+faststart',
]
const sound = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000']
const colour = [
  '-pix_fmt',
  'yuv420p',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-color_range',
  'tv',
  '-bsf:v',
  'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1',
]
const packageForWeb = (master, file, title, tall = false) => {
  const size = tall ? '1008:1792' : '1920:1080'
  transcode(
    '-i',
    master,
    '-vf',
    'fps=30,scale=' + size + ':flags=lanczos,setsar=1',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.1',
    '-g',
    '60',
    '-bf',
    '2',
    '-threads',
    '6',
    '-preset',
    'slow',
    '-crf',
    '16',
    '-maxrate',
    '17M',
    '-bufsize',
    '14M',
    ...colour,
    '-c:a',
    'copy',
    ...metadata(title),
    file,
  )
  console.log(file, statSync(file).size, 'bytes')
}
// Check the uncut take against integer physics ticks independently of
// the browser's floating-point media timestamps and sampling code.
function verifyRun(trace) {
  const cup = unpack(readFileSync('public/sundaze-race.gp', 'utf8').trim())
  const replay = new Replay(course(cup.tracks[0]), cup.b[0])
  const launch = Math.round(proofGrid * 60)
  const fields = ['s', 'u', 'v', 'turn', 'slip', 'boost', 'hit', 'finish']
  for (const [frame, [i, t, ...state]] of trace.entries()) {
    assert.equal(i, frame)
    assert.equal(t, frame / 60)
    const tick = Math.max(0, Math.min(replay.result.ticks, (frame - launch) * (HZ / 60)))
    const car = replay.samples[tick]
    for (const [k, field] of fields.entries()) {
      assert.ok(Math.abs(state[k] - car[field]) < 1e-6, `frame ${frame} / tick ${tick} / ${field}`)
    }
  }
  console.log('Verified', trace.length, 'frames against', replay.result.ticks, 'physics ticks')
}
const tasks = process.argv.slice(2)
for (const id of tasks.length ? tasks : Object.keys(titles)) {
  const title = titles[id]
  if (!title) throw Error('Unknown cut ' + id)
  const short = id !== 'run' && id !== 'keyboard' && id !== 'start'
  const dest =
    'media/git-gp' +
    (id === 'wide' ? '' : id === 'tall' ? '-vertical' : id === 'run' ? '-uncut' : '-' + id) +
    '.mp4'
  if (id === 'keyboard' || id === 'start') {
    const launch = id === 'start'
    transcode(
      '-i',
      launch ? '.work/reverse-final.webm' : '.work/real-final.webm',
      ...(launch ? ['-t', '29'] : []),
      '-vf',
      launch ? 'fps=30,fade=t=out:st=28.55:d=0.45' : 'fps=30',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-threads',
      '6',
      '-pix_fmt',
      'yuv420p',
      ...sound,
      '-af',
      launch ? 'volume=-2.5dB,afade=t=out:st=28.55:d=0.45' : 'volume=-2.5dB',
      ...metadata(title),
      dest,
    )
    continue
  }
  const base = '.work/final-' + id
  const trace = JSON.parse(readFileSync(base + '.json', 'utf8'))
  assert.equal(trace.length, (short ? feature.short : runLength(feature.winner)) * 60)
  assert.ok(trace.some((row) => row.at(-1) === feature.winner))
  if (id === 'run') verifyRun(trace)
  if (id === 'tall' || id === 'night')
    assert.deepEqual(trace, JSON.parse(readFileSync('.work/final-wide.json', 'utf8')))
  const master = short ? 'media/masters/' + id + '-60fps.mp4' : dest
  transcode(
    '-i',
    base + '.mp4',
    '-i',
    short ? '.work/score-final.wav' : '.work/proof.wav',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    ...colour,
    ...sound,
    '-af',
    short ? 'anull' : 'volume=-2.5dB',
    ...metadata(title),
    master,
  )
  console.log(master, statSync(master).size, 'bytes')
  if (short) packageForWeb(master, dest, title, id === 'tall')
  if (id === 'wide') {
    transcode(
      '-i',
      master,
      '-vf',
      'fps=30,scale=960:540:flags=lanczos',
      '-c:v',
      'libx264',
      '-g',
      '60',
      '-threads',
      '6',
      '-preset',
      'slow',
      '-crf',
      '22',
      '-maxrate',
      '2750k',
      '-bufsize',
      '3200k',
      ...colour,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      ...metadata(title),
      'public/sundaze.mp4',
    )
  }
}
