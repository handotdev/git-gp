// Optional draw readback on a normal release page. Do not mix these
// measurements with frame pacing: sampling the GPU can force a flush.
export function measureLamps(rematch) {
  const image = document.getElementById('screen')
  const canvas = document.createElement('canvas')
  const w = (canvas.width = 208),
    h = (canvas.height = 112)
  const g = canvas.getContext('2d', { willReadFrequently: true })
  const first = performance.now(),
    round = document.querySelector('.race-tools')
  const samples = []
  window.lampCheck = new Promise((resolve) => {
    function inspect() {
      const t = performance.now()
      if (t - first > (rematch ? 640 : 4600)) {
        const width = image.width,
          height = image.height
        // Only the gantry region. Keep red pixels, no images or URLs.
        g.drawImage(image, width * 0.25, height * 0.04, width * 0.5, height * 0.42, 0, 0, w, h)
        const bytes = g.getImageData(0, 0, w, h).data
        const mask = new Uint8Array(w * h)
        for (let i = 0; i < mask.length; i++) {
          const j = 4 * i
          if (bytes[j] > 210 && bytes[j + 1] < 136 && bytes[j + 2] < 95)
            mask[i] = bytes[j] + bytes[j + 1] * 0.5 - 105
        }
        samples.push({ stamp: performance.timeOrigin + t, mask, go: round.classList.contains('go') })
      }
      if (t - first > 15500 || samples.at(-5)?.go) return resolve(finish())
      requestAnimationFrame(inspect)
    }
    requestAnimationFrame(inspect)
  })
  function finish() {
    const j = samples.findIndex((s) => s.go)
    if (j < 5) return { error: 'no start' }
    const final = samples[j - 5].mask
    const points = (x, dx) => [-2, -1, 0, 1, 2].map((i) => x + Math.round(i * dx))
    let score = 0,
      centers
    // Locate all five regularly spaced cores on one of the last
    // full-red frames. Freeze those coordinates for the whole sequence.
    for (let y = 3; y < h - 3; y += 2)
      for (let step = 9; step < 48; step += 0.25) {
        const line = points(w * y + w / 2, step)
        const value = line.reduce(
          (n, i) => n + final[i] + final[i + 1] + final[i - w] + final[i - 1] + final[i + w],
          0,
        )
        if (value > score && line.every((i) => final[i])) {
          score = value
          centers = line
        }
      }
    if (!centers) return { error: 'no five cores', frames: samples.length, peak: Math.max(...final) }
    const rows = samples.map((s) => ({
      time: s.stamp,
      on: centers.map((i) => !!s.mask[i]).filter(Boolean).length,
    }))
    const transitions = rows.filter((r, i) => !i || rows[i - 1].on !== r.on)
    const out = transitions.findLast((s, i) => !s.on && transitions[i - 1]?.on === 5)
    return {
      frames: rows.length,
      visual: out?.time,
      offset: out?.time - samples[j].stamp,
      transitions: transitions.map((s) => [s.on, +(s.time - samples[j].stamp).toFixed(2)]),
      last: rows.slice(j - 4).map((s) => s.on),
      centers: centers.map((i) => [i % w, Math.floor(i / w)]),
    }
  }
}
