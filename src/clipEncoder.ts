import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  Quality,
  canEncodeVideo,
  canEncodeAudio,
} from 'mediabunny'
const frameRate = 30,
  videoQuality = new Quality({ bitrate: 8_000_000 }),
  audioQuality = new Quality({ bitrate: 160_000 })
export type Format = { ext: 'mp4' | 'webm'; video: 'avc' | 'vp9'; audio: 'aac' | 'opus' | null }
export async function capabilities(width: number, height: number): Promise<Format | undefined> {
  const v = { width, height, quality: videoQuality, frameRate }
  const a = { numberOfChannels: 2, sampleRate: 48000, quality: audioQuality }
  let silent: Format | undefined
  for (const [ext, video, audio] of [
    ['mp4', 'avc', 'aac'],
    ['webm', 'vp9', 'opus'],
  ] as const) {
    if (!(await canEncodeVideo(video, v).catch(() => false))) continue
    if (await canEncodeAudio(audio, a).catch(() => false)) return { ext, video, audio }
    else silent ??= { ext, video, audio: null }
  }
  return silent
}
export async function encode(
  canvas: HTMLCanvasElement,
  format: Format,
  track: AudioBuffer | undefined,
  duration: number,
  render: (time: number) => void,
  progress: (ratio: number) => void,
  signal: AbortSignal,
) {
  const output = new Output({
    format: format.ext === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  })
  const video = new CanvasSource(canvas, {
    codec: format.video,
    quality: videoQuality,
    keyFrameInterval: 1,
  })
  output.addVideoTrack(video, { frameRate })
  const audio =
    track && format.audio ? new AudioBufferSource({ codec: format.audio, quality: audioQuality }) : null
  if (audio) output.addAudioTrack(audio)
  try {
    signal.throwIfAborted()
    await output.start()
    if (track && audio) {
      await audio.add(track)
      audio.close()
    }
    const count = duration * frameRate
    let last = 0
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted()
      render(i / frameRate)
      await video.add(i / frameRate, 1 / frameRate)
      if (performance.now() - last > 65) {
        last = performance.now()
        progress(i / count)
        await new Promise((ok) => setTimeout(ok, 0))
      }
    }
    video.close()
    signal.throwIfAborted()
    await output.finalize()
    progress(1)
    const data = output.target.buffer
    if (!data) throw Error('The browser could not save this clip.')
    return new Blob([data], { type: 'video/' + format.ext })
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  }
}
