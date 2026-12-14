import * as T from 'three'
import { MeshBuilder } from './mesh.ts'
import { offset, type Course } from './course.ts'
import type { Atlas } from './architecture.ts'
import { rnd } from './calendar.ts'
import { wordmark } from './identity.ts'
const ivory = 0xfff6d6,
  warm = 0xd9c8a2,
  lime = 0xd9ff4a,
  dark = 0x123432,
  green = 0x186259,
  red = 0xf44321
// Timing boxes and spectator stands are on the access causeways, outside
// the 53 weeks. The approach has to work even if week one is entirely blank.
export function paddock(t: Course, atlas: Atlas) {
  const group = new T.Group()
  for (const finish of [false, true]) {
    const structure = new MeshBuilder(),
      glass = new MeshBuilder(),
      detail = new MeshBuilder(),
      crowd = new MeshBuilder()
    const gate = t.at(finish ? t.length : 0)
    const pt = (s: number, z: number, y: number) => offset(gate, z, y - z * gate.bank, s)
    const panel = (
      x: number,
      z: number,
      y: number,
      w: number,
      h: number,
      reverse = false,
      announcement = false,
    ) => {
      const first = x + (reverse ? w : -w) / 2,
        last = 2 * x - first
      atlas.panel(
        announcement ? 'circuit' : 'spine',
        [pt(first, z, y + h / 2), pt(last, z, y + h / 2), pt(last, z, y - h / 2), pt(first, z, y - h / 2)],
        (g, w, h) => {
          if (!announcement) {
            g.fillStyle = '#fff3cd'
            g.fillRect(0, 0, w, h)
            wordmark(g, w / 2, h / 2, h * 0.695, undefined, undefined, true)
            g.fillStyle = '#ff451f'
            g.transform(1, 0, -0.231, 1, 0, 0)
            for (let i = 0; i < 3; i++) {
              g.fillRect(46 + i * 18, 0, 10, h)
              g.fillRect(w - 42 - i * 18, 0, 10, h)
            }
          } else {
            g.fillStyle = '#ff4d20'
            g.fillRect(0, 0, w, h)
            g.fillStyle = '#fff7e0'
            g.font = '92px Anton'
            g.transform(1, 0, -0.17, 1, 0, 0)
            g.fillText('PIT  /  07', w * 0.52, h * 0.524, w * 0.88)
          }
        },
      )
    }
    const block = (
      m: MeshBuilder,
      c: number,
      x: number,
      z: number,
      y: number,
      w: number,
      b: number,
      h: number,
    ) => m.material(c).box(pt(x, z, y), w, h, b, gate.yaw)
    const span = finish ? 74 : 122,
      x = finish ? 50 : -74
    for (const side of [-1, 1]) {
      const grandstand = side > 0
      let seed = finish ? 3290 : 1742
      const rand = () => rnd(++seed)
      block(structure, dark, x, side * 23, -4, span, 25.4, 9.5)
      block(structure, ivory, x, side * 23, 0.79, span + 0.5, 25.95, 1)
      for (let k = 0; k < 6; k++) {
        const xx = x + span * ((k + 0.5) / 6 - 0.5)
        block(detail, k % 2 ? red : green, xx, side * 10.04, 1.35, span / 6 - 0.044, 0.18, 0.81)
        block(detail, dark, xx, side * 10.09, 1.89, span / 6 - 0.044, 0.14, 0.39)
      }
      if (grandstand) {
        const levels = 12
        for (let j = 0; j < levels; j++) {
          const z = 14 + j * 1.36,
            y = 1.43 + j * 0.99
          block(structure, j % 3 ? warm : ivory, x, z + 1.21, y - 1.06, span - 2, 3.86, 2.2)
          for (let i = -span * 0.5 + 2; i < span * 0.5 - 2; i += 0.92) {
            const fx = x + i
            if ((fx - x + 1000) % 16 < 1.6 || rand() < 0.14) continue
            const pos = () => pt(fx + rand() * 0.11, z + rand() * 0.22, y + 0.12)
            const p = pos(),
              h = 1.07 + 0.36 * rand()
            const cloth = [red, dark, green, 0xffc641, ivory, 0x9cceca, 0x0a2128, 0xdaed6a, 0xd34b42][
              Math.floor(rand() * 9)
            ]
            function quad(y1: number, y2: number, w: number, c: number) {
              const P = (dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy, z: p.z })
              crowd.material(c).face(P(-w, y1), P(w, y1), P(w * 0.78, y2), P(-w * 0.78, y2))
            }
            quad(0.12, h * 0.72, 0.31, cloth)
            quad(
              h * 0.69,
              h * 0.98,
              0.181,
              [0xc58b5d, 0xf3bb7a, 0x522f22, 0xc28153][Math.floor(4 * rand())],
            )
            quad(h * 0.92, h + 0.08, 0.195, rand() > 0.78 ? cloth : 0x282827)
          }
        }
        for (let i = 0; i < 9; i++) {
          const xx = x + (i / 8 - 0.5) * span
          structure.material(ivory).beam(pt(xx, 32, 1.21), pt(xx, 29, 21.78), 0.44, 6, 0.26)
          structure.material(warm).beam(pt(xx, 31, 10.45), pt(xx, 22, 20.72), 0.27, 6, 0.17)
          const rear = pt(xx, 33, 21.57),
            lip = pt(xx, 12, 18.93)
          detail.material(dark).beam(rear, lip, 0.19, 5)
          if (i > 0) {
            const last = xx - span / 8
            structure.material(ivory).face(rear, lip, pt(last, 12, 18.93), pt(last, 33, 21.57))
            block(detail, i % 3 === 1 ? red : dark, xx - span / 16, 12, 19.34, span / 8, 0.33, 1.03)
          }
        }
        for (let k = 0; k < 8; k++)
          panel(x + span * ((k + 0.5) / 8 - 0.5), 11.76, 2.72, 12, 2.99, true, k % 4 === 1)
      } else {
        for (let i = 0; i < 5; i++) {
          const xx = x + (i / 5 - 0.4) * (span - 5)
          block(structure, dark, xx, -19, 5.31, span / 5 - 1.76, 12.6, 9)
          for (let k = 0; k < 4; k++) {
            const idx = xx + ((span / 5) * (k - 1.5)) / 4.43
            block(detail, 0x294b47, idx, -12.34, 3.35, span / 23, 0.9, 4.21)
            block(detail, ivory, idx, -12.32, 5.68, span / 23, 1, 0.23)
          }
          panel(xx, -11.67, 7.78, 16, 3.99, false, i === 4)
        }
        const storeys = finish ? 3 : 7
        for (let i = 0; i < storeys; i++) {
          const L = (span - 7) * (1 - (i === 0 ? 0 : i * 0.071)),
            Z = 11.81 + i * 0.61,
            Y = 10.35 + i * 4.08
          const XX = x - 1.64 * i
          block(structure, i === storeys - 1 ? red : ivory, XX, -Z - 10, Y, L + 2.41, 22, 0.74)
          block(detail, dark, XX, -Z - 10, Y + 0.36, L + 1.53, 21, 0.13)
          block(glass, i % 2 ? 0x196b67 : 0x287d73, XX, -Z - 10, Y + 2.33, L, 17.6, 4)
          for (let j = -L / 2; j <= L / 2; j += 3) {
            block(detail, 0x14564f, XX + j, -Z - 1.15, Y + 2.18, 0.179, 0.2, 3.93)
            if (j + 3 < L / 2 && rand() > 0.74)
              block(
                detail,
                rand() > 0.36 ? 0xe7cd91 : 0x6d9d8a,
                XX + j + 1.51,
                -Z - 1.13,
                Y + 2.42,
                2.69,
                0.19,
                2.88,
              )
          }
          block(detail, green, XX, -Z + 0.59, Y + 1.08, L + 0.36, 0.15, 1.11)
          block(detail, ivory, XX, -Z + 0.59, Y + 1.64, L + 0.37, 0.17, 0.094)
          if (i === storeys - 1) {
            block(structure, ivory, XX, -Z - 10, Y + 4.34, L + 4.55, 23, 0.77)
            block(structure, dark, XX, -Z - 11.51, Y + 4.92, L * 0.91, 18.65, 0.52)
            for (let j = -2; j <= 2; j++) {
              const xf = XX + L * 0.17 * j
              structure.material(dark).beam(pt(xf, -Z - 1, 4.8 + Y), pt(xf, -Z - 1, 14.1 + Y), 0.09, 5)
              detail
                .material(j === 0 ? lime : j % 2 ? red : ivory)
                .face(
                  pt(xf, -Z - 1, Y + 11.51),
                  pt(xf, -Z - 1, Y + 13.99),
                  pt(xf + 5.9, -Z - 0.74, Y + 13.47),
                  pt(xf + 5.9, -Z - 0.74, Y + 11.36),
                )
            }
          }
        }
      }
      // Race fencing. Keep the inner edge outside the collision rail.
      for (let i = 0; i <= span; i += 4) {
        const xx = x - span / 2 + i
        detail.material(dark).beam(pt(xx, 9.47 * side, 0.23), pt(xx, 9.48 * side, 3.76), 0.087, 4)
        detail.beam(pt(xx, 9.48 * side, 3.76), pt(xx, 8.93 * side, 4.51), 0.07, 4)
      }
      for (let n = 0; n <= 3; n++) {
        const z = (n === 3 ? 8.93 : 9.48) * side,
          h = n === 3 ? 4.51 : 1.92 + 0.86 * n
        detail.material(0x4b695c).beam(pt(x - span / 2, z, h), pt(x + span / 2, z, h), 0.046, 4)
      }
    }
    const glassmat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.19, metalness: 0.53 })
    const st = structure.mesh(),
      balcony = glass.mesh(glassmat)
    st.castShadow = true
    const end = new T.Group()
    end.add(st, balcony, detail.mesh(), crowd.mesh())
    group.add(end)
  }
  return group
}
