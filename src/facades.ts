import type { Course, Tower } from './course.ts'
import { rnd } from './calendar.ts'
import { MeshBuilder, type Point } from './mesh.ts'
import { liftRoof } from './roofs.ts'

// The three families below are detail on the outside of a glass shell.
// A building never reaches the edge of its parcel. Vary the construction
// rhythm along the drive, keeping the green glass visible from the air.
const limestone = 0xede1ba,
  bronze = 0xae986a,
  sage = 0x9cb59f,
  steel = 0x336568
export function facades(t: Course) {
  const m = new MeshBuilder()
  for (const b of t.towers) {
    const { x, z, h, dx, dz, d, kind } = b
    const road = t.at(t.distance(d.w))
    if (d.id === t.cal.peak || Math.abs(road.z - z) > 142 || Math.min(dx, dz) < 6) continue
    const sign = road.z < z ? -1 : 1
    const chance = rnd(d.id * 472 + 10)
    const season = Math.floor((Number(d.date.slice(5, 7)) % 12) / 3)
    const metal = [sage, limestone, 0xe1c692, 0x9bc5b2][season]
    const street = Math.abs(road.z - z) - dz < 62
    // The two straight faces seen during the approach. The same pitched
    // member is used on both faces, so all joints meet at each floor.
    if (kind === 0 || kind === 4) {
      const braced = (kind === 0 ? chance < 0.62 : chance > 0.66) && h >= 47
      for (const side of [false, true]) {
        const width = (side ? dx : dz) * 1.66
        const P = (a: number, y: number, off: number) =>
          side ? { x: x + a, y, z: z + sign * (dz + off) } : { x: x - dx - off, y, z: z + a }
        if (braced) {
          const base = 3.2,
            total = h * 0.937 - base
          const n = Math.max(2, Math.round(total / 17.4))
          const k = Math.max(1, Math.round(width / 11.5))
          const p = (i: number, j: number, r: number) => P(width * (i / k - 0.5), base + (j * total) / n, r)
          for (let i = 0; i < k; i++) {
            for (let j = 0; j < n; j++) {
              const flip = (i + j) % 2
              const a = p(i, j + flip, 0.31),
                v = p(i + 1, j + 1 - flip, 0.31)
              m.material(metal).beam(a, v, 0.373, 4)
              if ((i + j) % 2 && i > 0) m.material(steel).box(a, 0.93, 0.72, 0.96)
            }
          }
          for (let i of [0, k]) m.material(sage).beam(p(i, 0, 0.31), p(i, n, 0.31), 0.41, 5)
          for (let j = 0; j <= n; j++)
            m.material(j === n ? limestone : steel).beam(
              p(0, j, 0.39),
              p(k, j, 0.39),
              j === n ? 0.38 : 0.27,
              4,
            )
        } else if (street && chance < 0.88) {
          const n = Math.max(3, Math.ceil(width / 5.57))
          const y = h * 0.942
          for (let i = 0; i <= n; i++) {
            const a = (i / n - 0.5) * width
            const feet = chance < 0.42 ? 0 : Math.round(2 + Math.sin(i * 0.93) * 1.6) * 1.52
            const u = 3.2 + feet
            m.material(i % 3 === 0 ? metal : bronze)
            m.face(P(a, u, 0), P(a, y, 0), P(a + 0.34, y, 0.82), P(a + 0.34, u, 0.82))
            m.material(metal).face(
              P(a + 0.34, u, 0.82),
              P(a + 0.34, y, 0.82),
              P(a + 0.61, y, 0.86),
              P(a + 0.61, u, 0.86),
            )
            m.material(steel).face(
              P(a + 0.61, u, 0.86),
              P(a + 0.61, y, 0.86),
              P(a + 0.53, y, 0),
              P(a + 0.53, u, 0),
            )
          }
        }
      }
    } else if (kind === 2 || (kind === 3 && chance < 0.45)) {
      decks(m, b, sign, metal, street)
    } else if (kind === 1 && street) {
      // Split pergolas and a suspended garden at the first setback.
      const y = 0.58 * h,
        L = dx * 1.58
      m.material(metal).box({ x, y: y + 0.29, z: z + dz * sign }, L, 0.61, 3.44)
      m.material(steel).box({ x, y: y + 1.18, z: z + (dz + 1.62) * sign }, L, 1.08, 0.26)
      for (let i = 0; i < 8; i++) {
        const u = x + (L * (i - 3.5)) / 8
        const z0 = z + (dz + 0.82) * sign
        m.material([0x90bc49, 0x448144, 0x4e9847][(i + d.id) % 3])
        m.box({ x: u, y: y + 1.2, z: z0 }, L / 8, 1.36 + rnd(i * d.id), 1.13)
        m.material(metal).beam({ x: u, y: y + 0.28, z: z0 }, { x: u, y: y + 4.77, z: z0 }, 0.134, 4)
      }
      m.material(metal).box({ x, y: y + 4.81, z: z + dz * sign }, L + 0.54, 0.48, 4.06)
    }
  }
  const panels = liftRoof(m.mesh())
  // The shell already casts the bulk of the shadow.
  return panels
}

// Curved balconies wrap continuously from one face into the next. A dark
// soffit, a sunlit edge and a recessed rail remain legible in motion.
function decks(m: MeshBuilder, b: Tower, sign: number, material: number, street: boolean) {
  const { x, z, h, dx, dz, kind } = b
  const round = kind === 2 ? 0.635 : 0.348
  const step = street ? 7.4 : 11.9
  for (let y = 8.6, j = 0; y < h * 0.914; y += step, j++) {
    const taper = kind === 2 ? 1 - (0.137 * y) / h : y > h * 0.81 ? 0.92 : 1
    const X = dx * taper,
      Z = dz * taper
    const arc =
      (u: number, v: number, ax: number, az: number) =>
      (depth: number, dy: number): Point => ({
        x: x + u * X + ax * depth,
        y: y + dy,
        z: z + (v * Z + az * depth) * sign,
      })
    const points = [arc(-1, -1 + round, -1, 0)]
    for (let i = 0; i <= 6; i++) {
      const a = (i * Math.PI) / 12,
        u = -Math.cos(a),
        v = Math.sin(a)
      points.push(arc(-1 + (1 + u) * round, 1 + (v - 1) * round, u, v))
    }
    points.push(arc(1 - round, 1, 0, 1))
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      const depth = j % 3 === 0 ? 1.91 : 1.29
      m.material(steel).face(a(-0.65, -0.18), b(-0.65, -0.18), b(depth, -0.18), a(depth, -0.18))
      m.material(material).face(a(depth, -0.18), b(depth, -0.18), b(depth, 0.29), a(depth, 0.29))
      m.material(sage).face(a(-0.65, 0.29), b(-0.65, 0.29), b(depth, 0.29), a(depth, 0.29))
      if (j % 3 === 0 && street) {
        m.material(0x417b69).face(
          a(depth - 0.22, 0.29),
          b(depth - 0.22, 0.29),
          b(depth - 0.22, 1.25),
          a(depth - 0.22, 1.25),
        )
        m.material(0xd6e7c9).face(
          a(depth - 0.19, 1.19),
          b(depth - 0.19, 1.19),
          b(depth - 0.19, 1.32),
          a(depth - 0.19, 1.32),
        )
      }
    }
  }
}
