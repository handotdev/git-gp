import * as T from 'three'
import { rnd } from './calendar.ts'
import type { Tower } from './course.ts'
import { MeshBuilder } from './mesh.ts'
import { uniforms } from './sea.ts'

// Helidecks are numbered after their calendar day. A single atlas keeps
// all painted discs in one batch and their perspectives in world space.
function markings() {
  const map = document.createElement('canvas')
  const size = 144
  map.width = size * 6
  map.height = size * 6
  const g = map.getContext('2d')!
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (let date = 1; date <= 31; date++) {
    g.save()
    g.translate(size * (0.5 + (date % 6)), size * (0.5 + Math.floor(date / 6)))
    const circle = (r: number) => {
      g.beginPath()
      g.arc(0, 0, r, 0, Math.PI * 2)
    }
    g.fillStyle = '#2b6159'
    circle(69)
    g.fill()
    g.strokeStyle = '#e3ff82'
    g.lineWidth = 5
    circle(60)
    g.stroke()
    g.fillStyle = '#feffda'
    g.font = '900 66px Helvetica, sans-serif'
    g.fillText(String(date).padStart(2, '0'), 0, 4)
    for (let n = 0; n < 8; n++) {
      g.rotate(Math.PI / 4)
      g.fillStyle = '#ff771f'
      g.fillRect(-3, -69, 6, 6)
    }
    g.restore()
  }
  const tex = new T.CanvasTexture(map)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
// All vertices of a single rooftop stay inside the original 88 m lot.
// Reuse its exact rise curve so caps never punch through finished glass.
export function liftRoof(mesh: T.Mesh<T.BufferGeometry, T.Material>) {
  const material = mesh.material
  material.onBeforeCompile = (shader) => {
    shader.uniforms.morph = uniforms.morph
    shader.vertexShader =
      'uniform float morph;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float column=floor(position.x/88.+26.5);
      float offsetTime=.24*column/52.;
      transformed.y*=smoothstep(offsetTime,.76+offsetTime,morph);
    `,
      )
  }
  return mesh
}
export function rooftops() {
  const m = new MeshBuilder(),
    ink = new MeshBuilder()
  function add(tower: Tower, cap: number) {
    const { x, z, h, dx, dz, d, kind } = tower
    const y = h + 1.32 + cap
    const size = Math.min(dx, dz)
    if (size < 8 || cap > 19) return
    const pick = rnd(955 + d.id * 233)
    const point = (a: number, b: number, height = 0) => ({ x: x + dx * a, y: y + height, z: z + dz * b })
    const cream = 0xe1e3bf,
      rail = 0x1c574f
    if (pick < 0.228 && kind !== 2 && kind !== 4) {
      // A circular landing pad cantilevered slightly over the penthouse.
      const r = size * 0.65
      m.material(rail).beam(point(0, 0, -0.27), point(0, 0, 0.41), r, 16, r * 1.035)
      const num = Number(d.date.slice(-2))
      const u = ((num % 6) + 0.5) / 6,
        v = 1 - (Math.floor(num / 6) + 0.5) / 6
      const start = ink.positions.length / 3
      const a = r * 1.058,
        p = point(0, 0, 0.417)
      ink.point({ ...p, x: x + a, z: z - a }, u - 0.083, v + 0.083)
      ink.point({ ...p, x: x + a, z: z + a }, u + 0.083, v + 0.083)
      ink.point({ ...p, x: x - a, z: z + a }, u + 0.083, v - 0.083)
      ink.point({ ...p, x: x - a, z: z - a }, u - 0.083, v - 0.083)
      ink.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    } else if (pick < 0.473) {
      // Glazed sawtooth skylights. Their dimensions follow each parcel.
      for (let k = 0; k < 4; k++) {
        const a = -0.426 + k * 0.224
        const p = point(a, -0.425, 0.11),
          q = point(a, 0.425, 0.11)
        const r = point(a + 0.176, 0.425, 1.44),
          s = point(a + 0.176, -0.425, 1.44)
        m.material(k % 2 ? 0x208e83 : 0x22665d).face(p, q, r, s)
        m.material(cream).face(s, r, point(a + 0.223, 0.425, 0.1), point(a + 0.223, -0.425, 0.1))
      }
    } else if (pick < 0.705) {
      const side = kind === 4 || kind === 2 ? 0.22 : 0
      m.material(cream).box(point(side, 0, 0.081), dx * 0.46, 0.22, dz * 0.836)
      m.material(0x169f99).box(point(side, 0, 0.19), dx * 0.393, 0.057, dz * 0.75)
      m.material(0x71edc8).box(point(side, 0, 0.235), dx * 0.337, 0.02, dz * 0.69)
      m.material(0x235444).box(point(-0.34, 0, 0.19), dx * 0.173, 0.51, dz * 0.881)
      for (let i = -2; i <= 2; i++) {
        const n = rnd(77 * d.id + i)
        m.material(n > 0.42 ? 0x74af3a : 0x358a46).beam(
          point(-0.34, i * 0.162, 0.39),
          point(-0.34, i * 0.162, 1.5 + n * 2),
          0.8 + size * 0.025,
          5,
          0.42,
        )
      }
    } else {
      // Service stair, louvred plant and a safety rail on the sun side.
      m.material(rail).box(point(0.2, 0.12, 1.31), dx * 0.43, 2.62, dz * 0.48)
      m.material(cream).box(point(0.2, 0.12, 2.71), dx * 0.462, 0.22, dz * 0.5)
      for (let j = -1; j <= 1; j++) {
        m.material(0x87ad91).box(point(-0.265, j * 0.287, 0.52), dx * 0.244, 0.94, dz * 0.178)
        m.material(0x24554e).box(point(-0.265, j * 0.287, 1.06), dx * 0.212, 0.14, dz * 0.159)
      }
      m.material(rail).box(point(0, 0.463, 0.37), dx * 0.94, 0.74, 0.26)
    }
  }
  const flush = () => {
    const labels = ink.mesh(
      new T.MeshBasicMaterial({ map: markings(), alphaTest: 0.39, side: T.DoubleSide }),
    )
    return new T.Group().add(liftRoof(m.mesh()), liftRoof(labels))
  }
  return { add, flush }
}
