import * as T from 'three'
import { MeshBuilder } from './mesh.ts'
import { rnd } from './calendar.ts'
import { type Course } from './course.ts'
import { uniforms } from './sea.ts'
// Model-making scale planting. Use the same tapered trunk and ribbed
// individual fronds repeatedly. Matrices are grouped for visibility culling.
function datePalm(low: boolean) {
  const m = new MeshBuilder()
  const center = { x: 0.842, y: 11.2, z: 0.45 }
  if (low) m.material(0x75513b).beam({ x: 0, y: 0, z: 0 }, center, 0.306, 4, 0.133)
  else {
    const bark = (u: number) => ({
      x: center.x * u * u,
      y: center.y * u,
      z: center.z * u + 0.175 * Math.sin(u * Math.PI),
    })
    for (let i = 0; i < 14; i++) {
      const r = 0.327 - 0.0117 * i
      m.material(i % 3 ? 0x8a6248 : 0x755344).beam(bark(i / 14), bark((i + 1) / 14), r, 7, r - 0.041)
    }
  }
  if (!low) {
    m.material(0x576335).beam({ ...center, y: 9.94 }, center, 0.2, 6, 0.474)
    for (let i = 0; i < 4; i++) {
      const p = {
        x: center.x + 0.29 * Math.cos(i * 1.57),
        y: center.y,
        z: center.z + 0.29 * Math.sin(i * 1.57),
      }
      m.material(0xd28632).beam({ ...p, y: p.y - 0.86 }, p, 0.101, 4, 0.231)
    }
  }
  for (let i = 0; i < (low ? 9 : 18); i++) {
    const phi = 2.397 * i
    const c = Math.cos(phi),
      s = Math.sin(phi),
      d = i / (low ? 9 : 18),
      len = 2.77 + 1.97 * rnd(67 * i) + d
    const A = 1.75 + rnd(i + 121) * 0.48,
      B = 3.6 - 6.11 * d
    const point = (q: number, w: number, raised = 0) => {
      const r = q * len * (0.53 + d * 0.54)
      const arc = A * Math.sin(Math.PI * q)
      return {
        x: center.x + c * r + s * w,
        y: center.y + arc + B * q + raised,
        z: center.z + s * r - c * w,
      }
    }
    const pigment = new T.Color([0xb0c946, 0x7eb947, 0x2b8e4c, 0x0f6c43, 0x256445][Math.floor(d * 5)])
    const steps = low ? 3 : 8
    for (let j = 0; j < steps; j++) {
      const a = j / steps,
        b = (j + 1) / steps
      for (const sign of [-1, 1]) {
        const wide = sign * (low ? 0.74 : 0.697) * (1.14 - d * 0.39)
        const edge = (q: number, spread = 0) =>
          point(q + spread, wide * (0.18 + Math.sin(q * Math.PI) * 0.82), -0.34)
        const light = (0.73 + 0.57 * rnd(j * 74 + i * 333 + 5 * sign)) * (sign === 1 ? 0.94 : 1.13)
        m.material(pigment.clone().multiplyScalar(light))
        m.face(point(a, 0), point(b, 0), edge(b, 0.038), edge(a, low ? 0.01 : 0.051))
        if (!low) {
          // A second set of coordinates for the chevron-shaped leaflets.
          // The ordinary [0,1] UVs on the trunk leave it opaque.
          m.tex.splice(-8, 8, 2 + a, 0, 2 + b, 0, 2 + b, 1, 2 + a, 1)
        }
      }
    }
  }
  return m.geometry()
}
function cypress(low: boolean) {
  const m = new MeshBuilder()
  m.material(0x523f23).beam({ x: 0, y: 0, z: 0 }, { x: 0, y: 3, z: 0 }, 0.31, 4, 0.18)
  const colors = [0x1e5134, 0x235a36, 0x357942, 0x488238, 0x719a38, 0x99ad49]
  const sides = low ? 6 : 11,
    layers = low ? 5 : 10
  function point(i: number, j: number, tuft = false) {
    const q = i / layers,
      p = j % sides,
      u = tuft ? q + 0.051 : q
    const theta = ((p + q * 0.45) * Math.PI * 2) / sides
    const seed = rnd(i * 137 + p * 245 + 1640)
    const radius =
      0.048 +
      (tuft ? 1.14 : 1) * (0.76 + 0.433 * seed) * 1.724 * Math.sin(Math.PI * (0.192 + q * 0.808)) ** 0.9
    return {
      x: radius * Math.cos(theta),
      y: 1.3 + u * 12.39 + seed * (i === layers ? 0.1 : 0.67),
      z: radius * Math.sin(theta),
    }
  }
  for (let i = 0; i < layers; i++) {
    for (let j = 0; j < sides; j++) {
      const shade = colors[Math.round((5 * i) / layers)]
      const pigment = new T.Color(shade).multiplyScalar(0.74 + rnd(j * 3277 + i * 419 + 31) * 0.68)
      const a = point(i, j),
        b = point(i, j + 1)
      m.material(pigment).face(a, b, point(i + 1, j + 1), point(i + 1, j))
      if (!low && i < layers - 1) {
        const branch = point(i, j + 0.66, true)
        branch.y += 0.622 + rnd(711 * j + 349 * i)
        m.material(pigment.multiplyScalar(1.22)).face(a, b, branch, branch)
      }
    }
  }
  return m.geometry()
}
export function promenade(t: Course) {
  const group = new T.Group()
  const foliage = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  foliage.onBeforeCompile = (s) => {
    s.uniforms.clock = uniforms.clock
    s.vertexShader =
      'uniform float clock; varying vec2 leaf;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      leaf=uv;
      float gust=sin(clock*1.8+instanceMatrix[3].x*.1+position.z*.17);
      transformed.z+=smoothstep(5.,14.,position.y)*(.16+.18*gust);
      transformed.y+=smoothstep(1.,3.,length(position.xz))*.121*gust;
    `,
      )
    s.fragmentShader =
      'varying vec2 leaf;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      if(leaf.x>1.9){
        float q=leaf.x-2.,v=leaf.y;
        float r=fract(q*23.-v*1.32);
        float base=1.-smoothstep(.035,.091,v);
        float seen=1.-smoothstep(.007,.037,fwidth(q));
        if(abs(r-.5)>.51-pow(v,1.42)*.323*seen&&base<.01)discard;
        diffuseColor.rgb*=.93+.27*seen*sin(6.283*r);
        diffuseColor.rgb+=vec3(.099,.116,.008)*base;
      }
    `,
      )
  }
  const dense = datePalm(false),
    simple = datePalm(true),
    conifers = cypress(false),
    slim = cypress(true)
  let seed = 72954
  const r = () => rnd(++seed)
  const point = new T.Object3D()
  const segments: { s: number; end: number; high: T.Group; low: T.Group; root: T.Group }[] = []
  for (let n = 0; n < 53; n += 4) {
    const high = new T.Group(),
      low = new T.Group(),
      root = new T.Group()
    const concrete = new MeshBuilder(),
      details = new MeshBuilder()
    const plants: T.Matrix4[] = [],
      pines: T.Matrix4[] = []
    for (const { x, z, dx, dz, d, h, kind } of t.towers) {
      if (d.w < n || d.w >= n + 4) continue
      const p = t.at(t.distance(d.w))
      if (Math.abs(z - p.z) > 158) continue
      // Highest density at the waterline visible from the course.
      const south = z > p.z ? -1 : 1
      const left = Math.abs(p.z - z) - dz > 11
      const plant = (x: number, z: number, y: number, size: number, evergreen = false) => {
        point.position.set(x, y, z)
        point.rotation.y = r() * Math.PI * 2
        point.scale.setScalar(size)
        point.updateMatrix()
        ;(evergreen ? pines : plants).push(point.matrix.clone())
      }
      const L = dx * 1.69,
        length = dz * 1.6
      const y = 3.45,
        base = z + south * (dz + 0.89)
      concrete.material(0x145248).box({ x, y: y - 0.71, z: base }, L + 1, 1.45, 5.36)
      concrete.material(0xf6e3b9).box({ x, y, z: base }, L + 1.5, 0.39, 5.82)
      concrete.material(0x769287).box({ x, y: y + 0.51, z: base + south * 2.41 }, L + 1.31, 0.71, 0.316)
      concrete.material(0x378542).box({ x, y: y + 0.45, z: base + south * 1.52 }, L + 0.4, 0.91, 1.56)
      const count = Math.max(1, Math.floor(L / (9.3 + 3.3 * r())))
      for (let i = 0; i < count; i++) {
        const px = x + ((i + 0.5) / count - 0.5) * L
        plant(px, base + south * 1.66, y, 0.82 + r() * 0.587, kind === 3 || kind === 4)
      }
      for (const side of [-1, 1]) {
        const z1 = z + side * (dz - 1.54)
        details.material(0xdce3ac).box({ x: x - dx - 0.25, y: 7.64, z: z1 }, 0.53, 9.3, 0.83)
      }
      if (!left || kind === 3 || kind === 0) {
        concrete.material(0x244d3b).box({ x: x - dx - 0.79, y: 2.14, z }, 5.01, 1.78, length + 0.62)
        concrete.material(0xede3b8).box({ x: x - dx - 0.79, y: 3.12, z }, 5.37, 0.4, length + 1.1)
        for (let i = 0; i < 3; i++)
          plant(x - dx - 2.41, z + length * (i - 1) * 0.38, 3.21, 0.89 + r() * 0.48, kind === 1)
      }
      if (kind === 0 || kind === 3) {
        details.material(0x1b5c48).box({ x, y: 8.44, z: base }, L, 0.67, 3.04)
        details.material(0xb8dc97).box({ x, y: 8.89, z: base }, L + 0.33, 0.29, 3.54)
        for (const sign of [-1, 1])
          details.material(0x457b66).box({ x: x + sign * (L * 0.47), y: 6, z: base }, 0.52, 4.93, 0.52)
      }
      if (kind === 1 && dx > 15 && dz > 18) {
        concrete
          .material(0xe8e4b4)
          .box({ x, y: h * 0.58, z: z + dz * 0.926 * south }, dx * 1.43, 0.65, dz * 0.144)
        for (let i = -1; i <= 1; i++)
          plant(x + i * dx * 0.49, z + dz * 0.926 * south, h * 0.58, 0.247 + r() * 0.123, true)
      }
    }
    if (!concrete.indices.length) continue
    function make(parent: T.Group, geo: T.BufferGeometry, list: T.Matrix4[], cast = false) {
      if (!list.length) return
      const mesh = new T.InstancedMesh(geo, foliage, list.length)
      list.forEach((x, i) => mesh.setMatrixAt(i, x))
      mesh.receiveShadow = true
      mesh.castShadow = cast
      parent.add(mesh)
    }
    make(high, dense, plants, true)
    make(low, simple, plants)
    make(high, conifers, pines, true)
    make(low, slim, pines)
    high.add(details.mesh())
    root.add(concrete.mesh(), high, low)
    group.add(root)
    segments.push({ s: t.distance(n) - 64, end: t.distance(n + 4) + 64, high, low, root })
  }
  function update(s: number, detail: boolean, overview: boolean) {
    for (const b of segments) {
      const d = Math.max(b.s - s, s - b.end)
      b.root.visible = overview || d < (detail ? 594 : 373)
      b.high.visible = !overview && detail && d < 160
      b.low.visible = !b.high.visible
    }
  }
  return { group, update }
}
