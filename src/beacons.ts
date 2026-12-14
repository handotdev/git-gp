import { rnd } from './calendar.ts'
import type { Course } from './course.ts'
import { MeshBuilder, type Point } from './mesh.ts'

// Three distinct daymarks sit beyond the Saturday and Sunday rows. Even
// the wide foot of the reefs is clear of the furthest calendar parcel.
const marks = [
  { x: -1264, z: -403, scale: 1, tint: 0xe73c1d, bands: 2 },
  { x: 173, z: 398, scale: 0.83, tint: 0x0f4e51, bands: 1 },
  { x: 1217, z: -397, scale: 1.13, tint: 0xe73c1d, bands: 3 },
]
export function stations(t: Course) {
  return t.cal.active < 130 ? marks : []
}
export function lighthouses(t: Course) {
  const m = new MeshBuilder(),
    ivory = 0xfff8d6,
    ink = 0x152e32
  for (const { x, z, scale, tint, bands } of stations(t)) {
    function at(y: number, x0 = 0, z0 = 0) {
      return { x: x + x0 * scale, y: y * scale, z: z + z0 * scale }
    }
    function course(c: number, bottom: number, top: number, r1: number, r2 = r1) {
      m.material(c).beam(at(bottom), at(top), r1 * scale, 16, r2 * scale)
    }
    // An irregular granite skirt, a paved landing, the keeper's house.
    let seed = Math.abs(x)
    const rand = () => rnd(++seed)
    for (let i = 0; i < 26; i++) {
      const u = (Math.PI * 2 * i) / 26
      const a = Math.sin(u) * (26 + 10 * rand()),
        b = Math.cos(u) * (16 + 8 * rand())
      const h = 2 + rand() * 5,
        r = 7 + rand() * 15
      m.material([0x5d6e65, 0xb4a477, 0x758878][i % 3])
      m.beam(at(-2, a, b), at(h, a - 3, b + 1), r * scale, 6, r * scale * 0.58)
      m.material(0xa8b87c).beam(at(h, a - 3, b + 1), at(h + 2, a - 4, b + 1), r * scale * 0.58, 6, 0)
    }
    course(0xa8946e, -1, 8, 31, 24)
    course(0xe3cca0, 8, 10, 24, 19)
    course(0xdee69c, 10, 10.05, 19, 0)
    m.material(ivory).box(at(13, 0, 13), 18 * scale, 6 * scale, 7 * scale)
    for (const side of [-1, 1]) {
      const a = at(16, -10, 13 + 4.56 * side),
        b = at(16, 10, 13 + 4.56 * side)
      m.material(tint).face(a, b, at(18, 10, 13), at(18, -10, 13))
    }
    course(ink, 10, 14, 10.6, 9.5)
    const n = bands * 2 + 1
    for (let j = 0; j < n; j++) {
      const u = j / n,
        v = (j + 1) / n
      course(j % 2 ? tint : ivory, 14 + u * 50, 14 + v * 50, 9.5 - u * 4, 9.5 - v * 4)
    }
    for (let j = 0; j < 5; j++) {
      m.material(ink).box(at(19 + 10 * j, -9.25 + j * 0.8), 0.95 * scale, 2.86 * scale, 1.6 * scale)
    }
    course(ink, 64, 67, 5.5, 8.6)
    course(ink, 67, 67.2, 8.6, 0)
    course(ink, 69, 69.4, 8.4)
    course(ivory, 67.15, 70.8, 5)
    course(0xffb42d, 70.8, 76.5, 5)
    course(tint, 76.5, 80, 6.5, 1.5)
    course(ink, 80, 85, 1.53, 0.14)
    const ring = (i: number, r: number, h: number): Point =>
      at(h, Math.sin((Math.PI * i) / 6) * r, Math.cos((Math.PI * i) / 6) * r)
    for (let j = 0; j < 12; j++) {
      m.material(ink).beam(ring(j, 8.3, 67), ring(j, 8.3, 69.1), 0.14 * scale, 4)
      m.beam(ring(j, 5, 70), ring(j, 5, 77), 0.19 * scale, 4)
    }
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const a = (13 + rand() * 12) * side,
          b = -3 - rand() * 8,
          h = 13 + rand() * 14
        m.material(ink).beam(at(5, a, b), at(h, a, b), 0.6 * scale, 4)
        m.material(i % 2 ? 0x2a6543 : 0x18553b).beam(
          at(9, a, b),
          at(h, a, b),
          2.67 * scale,
          5,
          0.14 * scale,
        )
      }
  }
  const mesh = m.mesh()
  // Match the much longer view distance of the headlands behind them.
  // The city itself uses a closer falloff to keep the next bend legible.
  mesh.material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <fog_vertex>',
      `
      #include <fog_vertex>
      #ifdef USE_FOG
        vFogDepth*=.55;
      #endif`,
    )
  }
  mesh.receiveShadow = false
  return mesh
}
