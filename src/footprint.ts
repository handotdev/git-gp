import { clamp, mix, smooth } from './calendar.ts'

// Convex plan view measured on mare.glb. Coordinates in metres along
// the chassis and across it. The front wing is narrower than the tyres,
// and the nose protrudes by 18 cm. A full-size rectangle hits empty air
// when a front wing just clears the endplate of the other car.
const flank = [
  { x: -2.56, z: 0.936 },
  { x: -1.96, z: 1.15 },
  { x: 1.93, z: 1.15 },
  { x: 2.49, z: 1.072 },
  { x: 2.667, z: 0.09 },
]
const diameterSquared = 4 * Math.max(...flank.map(({ x, z }) => x * x + z * z))

export function reach(yaw: number, side: number) {
  const s = side * Math.sin(yaw),
    c = Math.abs(Math.cos(yaw))
  let width = 0
  for (const p of flank) width = Math.max(width, p.x * s + p.z * c)
  return width
}

export const outline = [...flank.map(({ x, z }) => ({ x, z: -z })), ...flank.slice().reverse()]
const edges = outline.map((p, i) => {
  const q = outline[(i + 1) % outline.length]
  const length = Math.hypot(q.x - p.x, q.z - p.z)
  const x = (q.z - p.z) / length,
    z = (p.x - q.x) / length
  const lo = -p.x * z + p.z * x
  return { x, z, plane: p.x * x + p.z * z, lo, hi: lo + length }
})

type Body = { x: number; z: number; px: number; pz: number }

// Separating axes of both oriented cars in one road tangent plane.
// Test an outward-facing edge against the farthest point of the other
// car in the opposite direction. Mirrored flanks halve the support search.
export function intersect(a: Body, b: Body) {
  const dx = b.px - a.px,
    dz = b.pz - a.pz
  if (dx * dx + dz * dz > diameterSquared) return
  let depth = Infinity,
    nx = 0,
    nz = 0,
    reference = a,
    edge = edges[0],
    tip = 0
  for (let pass = 0; pass < 2; pass++) {
    const face = pass ? b : a,
      inc = pass ? a : b
    const cx = inc.px - face.px,
      cz = inc.pz - face.pz
    for (const e of edges) {
      const x = face.x * e.x - face.z * e.z,
        z = face.z * e.x + face.x * e.z
      const f = x * inc.x + z * inc.z,
        r = z * inc.x - x * inc.z
      const side = Math.abs(r)
      let low = Infinity,
        vertex = 0
      for (let i = 0; i < flank.length; i++) {
        const v = flank[i].x * f - flank[i].z * side
        if (v < low) {
          low = v
          vertex = i
        }
      }
      const d = e.plane - (cx * x + cz * z + low)
      if (d <= 0) return
      if (d < depth) {
        depth = d
        nx = x
        nz = z
        reference = face
        edge = e
        tip = r >= 0 ? vertex : outline.length - 1 - vertex
      }
    }
  }
  // Clip the incident edge to the reference face. Nearly parallel
  // surfaces share a patch. A sharper strike loads just one corner.
  const first = reference === a
  const inc = first ? b : a
  const f = nx * inc.x + nz * inc.z,
    r = nz * inc.x - nx * inc.z
  const before = (tip + outline.length - 1) % outline.length
  const dot = (i: number) => edges[i].x * f + edges[i].z * r
  const incident = dot(before) < dot(tip) ? before : tip
  const other = incident === tip ? (tip + 1) % outline.length : before
  const origin = (inc.pz - reference.pz) * nx - (inc.px - reference.px) * nz
  const project = (i: number) => origin - outline[i].x * r + outline[i].z * f
  const one = clamp(project(tip), edge.lo, edge.hi)
  const two = clamp(project(other), edge.lo, edge.hi)
  const tilt = Math.abs(edges[incident].x * r - edges[incident].z * f)
  const along = mix((one + two) / 2, one, smooth(0.012, 0.075, tilt))
  const plane = edge.plane - depth * 0.5
  const x = reference.px + nx * plane - nz * along
  const z = reference.pz + nz * plane + nx * along
  return { depth, nx: first ? nx : -nx, nz: first ? nz : -nz, x, z }
}
