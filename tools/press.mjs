// Render straight from the bundled photo finish. The face of the car,
// shadows, wheel rotation and even the groove in the road are the game.
import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
const b = await browser(),
  out = process.env.OUT || '.work/press'
await mkdir(out, { recursive: true })
try {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 500))
  })
  await p.goto(base)
  await p.waitForFunction(() => !!window.gp)
  await p.evaluate(async () => {
    const gp = window.gp,
      w = gp.world
    gp.freeze()
    await gp.assets
    const { offset } = await import('/src/course.ts')
    const { wordmark } = await import('/src/identity.ts')
    const { palette } = await import('/src/calendar.ts')
    const { createCut } = await import('/src/shoot.ts')
    const { hero, track: t } = await createCut('cut')
    const W = 1200,
      H = 630
    w.load(t)
    w.circuit.refresh()
    w.resize(W, H, 2)
    w.high = true
    const canvas = document.createElement('canvas')
    canvas.width = W * 2
    canvas.height = H * 2
    const g = canvas.getContext('2d')
    g.scale(2, 2)
    window.picture = ([s, z, x, y, fov, roll, night = false, design = 0]) => {
      const car = hero.frame(hero.timeAt(s))
      w.night = night
      w.stage(car, 7.5, 0, false, undefined, hero.trace)
      w.visible(0, true, true)
      w.city.update(1, s, true, true)
      const a = t.at(s),
        cam = w.camera
      const R = w.cars.vehicle
      const rig = w.cars.playerRig
      R.updateMatrixWorld(true)
      cam.position.set(x, y, z).applyMatrix4(rig.matrixWorld)
      cam.up.set(0, 1, 0)
      const focus = offset(a, car.u, 0.68, 0.21)
      cam.lookAt(focus.x, focus.y, focus.z)
      cam.rotateZ(roll)
      cam.near = 0.042
      cam.fov = fov
      cam.setViewOffset(W, H, design ? -267 : -187, design ? -21 : -85, W, H)
      cam.updateProjectionMatrix()
      w.expose(car, undefined, 0.64)
      cam.clearViewOffset()
      g.drawImage(w.renderer.domElement, 0, 0, W, H)
      if (design) {
        const paper = '#f6f3e8',
          ink = '#092922',
          red = '#f33919'
        const dark = design === 2 || design === 3
        const left = 48
        if (design === 3) {
          const shade = g.createLinearGradient(0, 0, 725, 251)
          shade.addColorStop(0, '#021c1bf7')
          shade.addColorStop(0.51, '#00241cef')
          shade.addColorStop(1, '#001d1800')
          g.fillStyle = shade
          g.fillRect(0, 0, W, H)
        } else {
          g.fillStyle = dark ? ink : paper
          g.beginPath()
          g.moveTo(0, 0)
          g.lineTo(536, 0)
          g.lineTo(347, 630)
          g.lineTo(0, 630)
          g.closePath()
          g.fill()
        }
        g.save()
        if (design !== 3) {
          g.translate(left + 6, 41)
          g.transform(1, 0, -0.29, 1, 0, 0)
          for (let x = 0; x < 13; x++)
            for (let y = 0; y < 3; y++) {
              if ((x + y) % 2 === 0) {
                g.fillStyle = dark ? '#d3ff49' : ink
                g.fillRect(x * 11, y * 11, 11.05, 11.05)
              }
            }
        }
        g.restore()
        wordmark(g, left, design === 3 ? 179 : 211, design === 3 ? 138 : 119, dark ? paper : ink, red)
        g.textBaseline = 'middle'
        g.fillStyle = dark ? paper : ink
        g.font = '735 33px "Inter Variable"'
        g.letterSpacing = '-1.5px'
        g.fillText('Race your GitHub year.', left, design === 3 ? 303 : 318, 363)
        g.letterSpacing = '0px'
        const q = design === 3 ? 6.92 : 6.22,
          ty = design === 3 ? 381 : 399
        for (const d of t.cal.days) {
          g.fillStyle = dark
            ? ['#ffffff23', '#078652', '#1aaf67', '#58d67d', '#aff997'][d.level]
            : palette[d.level]
          g.beginPath()
          g.roundRect(left + d.w * q + 0.42, ty + d.r * q + 0.42, q - 0.84, q - 0.84, 0.52)
          g.fill()
        }
        g.lineJoin = 'round'
        g.lineCap = 'round'
        g.beginPath()
        for (const v of t.knots) g.lineTo(left + q * (26.5 + v.x / 88), ty + q * (3.5 + v.z / 88))
        g.strokeStyle = paper
        g.lineWidth = 3.9
        g.stroke()
        g.strokeStyle = red
        g.lineWidth = 2.33
        g.stroke()
        if (design !== 3) {
          g.save()
          g.translate(left + 12, 544)
          g.transform(1, 0, -0.23, 1, 0, 0)
          g.fillStyle = red
          g.fillRect(0, 0, 4, 38)
          g.fillRect(8, 0, 8, 38)
          g.fillRect(20, 0, 52, 38)
          g.fillStyle = paper
          g.font = '400 26px Anton'
          g.fillText('07', 34, 21)
          g.restore()
        }
      }
      const preview = document.createElement('canvas')
      preview.width = W
      preview.height = H
      const q = preview.getContext('2d')
      q.imageSmoothingQuality = 'high'
      q.drawImage(canvas, 0, 0, W, H)
      return preview.toDataURL('image/jpeg', 0.956)
    }
  })
  const frames = [
    [210, -3.62, 5.67, 1.49, 34, -0.05],
    [812, -3.1, 6.19, 1.13, 34, 0.08],
    [822, -4.46, 6.91, 1.21, 32, 0.077],
    [1220, -4.62, 5.72, 1.42, 37, 0.089],
    [2047, -3.47, 6.11, 1.4, 33, 0.058],
    [2162, -4.6, 5.88, 1.29, 32, 0.12],
    [2325, -4.46, 6.61, 1.21, 33, 0.059],
    [2502, -3.1, 6.19, 1.13, 34, 0.08],
    [2640, -3.4, 5.67, 1.17, 33, 0.068],
    [2760, -4.53, 6.68, 1.41, 31, 0.125],
    [3019, -4.58, 6.95, 1.47, 31, 0.16],
    [3498, -5.27, 5.74, 1.3, 37, -0.112],
    [4267, -2.95, 6.11, 1.08, 31, 0.053],
    [4622, -4.9, 5.64, 1.53, 35, 0.09],
    [809, 4.77, -5.74, 1.53, 38, 0.08],
    [2349, 3.88, -5.74, 1.43, 35, -0.067],
  ]
  const layouts = [4258, 4264, 4267, 4270, 4272, 4276].flatMap((s) =>
    [1, 2].map((n) => [s, -2.95, 6.11, 1.14, 31.8, 0.082, false, n]),
  )
  for (const [i, params] of (process.argv.includes('shots') ? frames : layouts).entries()) {
    const data = await p.evaluate((v) => window.picture(v), params)
    await writeFile(out + '/' + i + '.jpg', Buffer.from(data.split(',')[1], 'base64'))
  }
} finally {
  await b.close()
}
