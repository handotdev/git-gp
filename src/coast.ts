// The coastline sits outside the calendar. Only the boats, markers and
// spray occupy the canals, so even an empty year still has no towers.
import * as T from 'three'
import { mix, rnd, smooth } from './calendar.ts'
import { offset, type Course } from './course.ts'
import { uniforms, common } from './sea.ts'
import { MeshBuilder, type Point } from './mesh.ts'
import { lighthouses, stations } from './beacons.ts'
import { terns } from './terns.ts'
const tau = Math.PI * 2
function headlands() {
  const land = new MeshBuilder()
  const distant = new MeshBuilder()
  let n = 571
  const rand = () => rnd(++n)
  function island(x: number, z: number, w: number, b: number, height: number) {
    const segs = height < 76 ? 18 : 44
    const az = rand() * tau
    const rim = Array.from({ length: segs }, (_, i) => {
      const theta = (tau * i) / segs
      const fall = Math.sin(theta * 3 - az * 0.26) * 0.11 + Math.sin(theta * 6 + az * 0.51) * 0.09
      return {
        x: Math.sin(theta) * w * (1 + fall),
        z: Math.cos(theta) * b * (1 + fall),
        crest: height * (0.87 + fall + rand() * 0.112),
        fracture: rand(),
      }
    })
    const sweep = rand() * 0.75 - 0.39
    let prev: Point[] = [],
      shelf: Point[] = []
    for (const [scale, y] of [
      [1.04, -0.09],
      [0.993, 0.053],
      [0.964, 0.128],
      [0.862, 0.223],
      [0.76, 0.34],
      [0.66, 0.628],
      [0.55, 0.655],
      [0.424, 0.81],
      [0.25, 0.89],
      [0.117, 0.988],
      [0, 1],
    ]) {
      const row = rim.map((r) => {
        const a = scale * (0.91 + r.fracture * 0.11 + 0.086 * rand())
        const local = r.crest * (0.9 + rand() * 0.11)
        return {
          x: x + r.x * a + sweep * w * (1 - scale),
          y: mix(height, local, smooth(0, 0.54, scale)) * y,
          z: z + r.z * a,
        }
      })
      if (prev.length)
        for (let i = 0; i < row.length; i++) {
          const j = (i + 1) % row.length
          const rock =
            y < 0.061
              ? 0xf4dca4
              : y <= 0.128
                ? 0xb8bc9b
                : y <= 0.34
                  ? 0x5c826b
                  : y <= 0.63
                    ? 0x668e82
                    : 0x76a384
          const tint = new T.Color(rock).multiplyScalar(0.65 + 0.51 * rand())
          land.material(tint).face(prev[i], prev[j], row[i], row[i])
          land.material(tint.multiplyScalar(0.97 + rand() * 0.23)).face(row[i], prev[j], row[j], row[j])
        }
      // Reuse the same rim vertices to preserve the skyline on a phone.
      // Omit hidden contours and halve the resolution along each ridge.
      if (y !== 0.128 && y !== 0.223 && y !== 0.655 && y !== 0.89) {
        if (shelf.length)
          for (let i = 0; i < row.length; i += 2) {
            const j = (i + 2) % row.length
            const rock = y < 0.061 ? 0xf4dca4 : y <= 0.34 ? 0x5c826b : y <= 0.63 ? 0x668e82 : 0x76a384
            const tint = new T.Color(rock).multiplyScalar(
              0.727 + 0.36 * rnd(i * 347 + Math.round(height * 144 * y)),
            )
            distant.material(tint).face(shelf[i], shelf[j], row[j], row[i])
          }
        shelf = row
      }
      prev = row
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 8; i++)
      island(
        -3200 + i * 911 + rand() * 212,
        sign * (1700 + rand() * 715),
        650 + rand() * 981,
        594 + rand() * 440,
        264 + rand() * 406,
      )
    for (let i = 0; i < 10; i++) {
      const x = -2631 + i * 568 + 512 * rand(),
        d = 672 + 713 * rand()
      island(x, sign * d, 212 + rand() * 439, 181 + rand() * 111, 61 + rand() * 211)
      if (rand() > 0.49) island(x + 216, sign * (d - 120), 88 + rand() * 141, 102, 19 + rand() * 66)
    }
  }
  for (let i = 0; i < 8; i++)
    island(5280 + 620 * rand(), (i - 4) * 710, 1135, 571 + rand() * 433, 361 + rand() * 697)
  island(3375, -615, 437, 730, 211)
  island(3817, 1065, 648, 984, 312)
  island(2940, 283, 173, 273, 88)
  island(2840, 147, 78, 141, 48)
  const geo = land.geometry()
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms,
    vertexShader: `varying vec3 N,C,P;
      void main(){
        N=normal;C=color;P=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader:
      common +
      `
    varying vec3 N,C,P;
    void main(){
      vec3 V=cameraPosition-P;
      float dist=length(V);
      vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.);
      float s=max(.0,dot(n,solar));
      float grain=texture2D(noiseMap,P.xz*.0018+P.y*.00016).b;
      vec3 slope=pow(C,vec3(.455))*(vec3(.63,.78,.92)+vec3(.73,.55,.26)*s+grain*.16);
      vec3 cold=mix(vec3(.34,.64,.66),vec3(.84,.806,.679),pow(sat(dot(-normalize(V),solar)),6.));
      float depth=smoothstep(240.,1916.,dist);
      vec3 color=mix(slope,cold,.18+.743*depth);
      float veil=1.-exp(-.000282*max(0.,dist-220.));
      float foam=1.-smoothstep(0.,1.5,max(0.,P.y));
      color=mix(color,vec3(.95,.936,.739),min(1.,veil+.183*exp(-P.y*.015)+.193*foam));
      if(P.y<-.14)discard;
      if(night>0.){
        vec3 twilight=mix(slope*vec3(.138,.18,.319),vec3(.247,.275,.517),min(.98,depth*.81+veil));
        twilight+=vec3(.14,.073,.083)*pow(sat(dot(-normalize(V),vec3(.882,.04,.47))),5.);
        // Small pairs of lights trace the foot of the cliffs.
        float house=step(.914,hash(floor(P.xz*.17)));
        twilight+=house*(1.-smoothstep(0.,3.7,abs(P.y-7.)))*vec3(.921,.641,.308);
        color=mix(color,twilight,night);
      }
      gl_FragColor=vec4(color,1.);
    }`,
  })
  const mesh = new T.Mesh(geo, mat),
    simple = new T.Mesh(distant.geometry(), mat)
  mesh.userData.horizon = simple.userData.horizon = true
  const root = new T.Group().add(mesh, simple)
  return {
    root,
    level: (high: boolean) => {
      mesh.visible = high
      simple.visible = !high
    },
  }
}
function fleet(t: Course) {
  const m = new MeshBuilder()
  const creams = 0xfff2cf,
    coral = 0xff5328,
    dark = 0x143238
  const seeds: number[] = []
  let n = 1034
  const r = () => rnd(++n)
  function wave(id: number) {
    while (seeds.length * 3 < m.positions.length) seeds.push(id)
  }
  function mast(p: Point, dir: number, scale: number) {
    const c = Math.cos(dir) * scale,
      s = Math.sin(dir) * scale
    function P(x: number, y: number, z: number) {
      return { x: p.x + x * c - z * s, y: p.y + y * scale, z: p.z + x * s + z * c }
    }
    const tint = [0xe9ff60, 0xff6740, 0x17bfa5, 0xffb328, 0x136058][Math.floor(5 * r())]
    for (const sign of [-1, 1]) {
      m.material(dark).face(P(-5, 0, sign), P(5.2, 0, 0), P(6.81, 1.48, 0), P(-5, 1.11, sign * 1.49))
      m.material(creams).face(
        P(-5, 1.11, sign * 1.5),
        P(6.81, 1.48, 0),
        P(6.81, 1.25, 0),
        P(-5, 0.78, sign * 1.5),
      )
      m.material(0xd7f0d7).face(
        P(-5, 1.07, sign * 1.51),
        P(-5, 1.07, 0),
        P(6.81, 1.47, 0),
        P(6.81, 1.47, 0),
      )
    }
    m.material(0xe8dbb3).box(P(-1, 1.47, 0), 4 * scale, 0.91 * scale, 1.6 * scale, dir)
    m.material(dark).box(P(-1, 1.61, 0), 4.02 * scale, 0.29 * scale, 1.68 * scale, dir)
    m.beam(P(0.54, 0.91, 0), P(0.54, 17.34, 0), 0.091 * scale, 4)
    for (let i = 0; i < 7; i++) {
      const a = i / 7,
        b = (i + 1) / 7
      const A = (k: number) => P(0.42, 2.76 + 14 * k, 0)
      const B = (k: number) => P(-5 + 5.41 * k, 2.86 + 13.9 * k, (1 - k) * 0.95)
      const C = (k: number) =>
        P(6 - 5.42 * k, 1.65 + 14.59 * k, (1 - k) * -0.51 + Math.sin(k * Math.PI) * -0.78)
      const D = (k: number) => P(1.11 - 0.52 * k, 2.23 + 14.05 * k, 0.05)
      m.material(i === 4 || i > 5 ? tint : creams).face(A(a), B(a), B(b), A(b))
      m.material(i === 2 || i === 3 ? tint : 0xfff3d8).face(C(a), D(a), D(b), C(b))
    }
    wave(r() * tau)
  }
  function buoy(p: Point, size: number, id: number) {
    const a = (y: number) => ({ ...p, y: y * size })
    m.material(dark).beam(a(-0.56), a(0.49), size * 1.82, 8, size * 1.73)
    m.material(id % 2 ? coral : 0xfead12).beam(a(0.48), a(1.54), size * 1.73, 8, size * 0.95)
    m.material(creams).beam(a(1.54), a(2.19), size * 0.95, 8, size * 0.51)
    m.material(dark).beam(a(2.19), a(3.85), size * 0.26, 5, size * 0.15)
    m.material(id % 2 ? coral : 0xedff57).box(a(3.92), size * 0.61, size * 0.71, size * 0.61)
    wave(r() * tau)
  }
  // Keep water furniture off the surface and out of tower rectangles.
  const clear = (p: Point, d: number) => {
    if (stations(t).some((b) => Math.hypot(b.x - p.x, b.z - p.z) < d + 63 * b.scale)) return false
    const prox = t.distance(p.x / 88 + 26)
    for (let i = -90; i <= 90; i += 9) {
      const a = t.at(prox + i)
      if (Math.hypot(p.x - a.x, p.z - a.z) < d + 10) return false
    }
    return !t.towers.some((b) => Math.abs(b.x - p.x) < b.dx + d + 2 && Math.abs(b.z - p.z) < b.dz + d + 2)
  }
  const open = t.cal.active < 32
  for (let s = -64, i = 0; s < t.length + 103; s += open ? 37 : 49, i++) {
    const p = t.at(s)
    for (const j of [-1, 1]) {
      const b = { ...offset(p, j * (17.2 + 9 * r())), y: 0 }
      if (clear(b, 4)) buoy(b, 0.64 + 0.52 * r(), i + (j === 1 ? 1 : 0))
    }
  }
  const fleet: Point[] = []
  for (let i = 0; i < (open ? 98 : 109); i++) {
    const p = t.at(r() * (t.length + 216) - 130)
    const v = { ...offset(p, (r() > 0.5 ? 1 : -1) * (44 + r() ** 2 * 281)), y: 0 }
    if (!clear(v, 17) || fleet.some((b) => Math.hypot(v.x - b.x, v.z - b.z) < 41)) continue
    mast(v, (0.17 + 0.72 * r()) * Math.PI, 0.71 + r() * 1.05)
    fleet.push(v)
  }
  const mat = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  mat.onBeforeCompile = (s) => {
    s.uniforms.clock = uniforms.clock
    s.vertexShader =
      'attribute float phase; uniform float clock;\n' +
      s.vertexShader
        .replace(
          '#include <begin_vertex>',
          `
      #include <begin_vertex>
      transformed.y+=.212*sin(clock*2.2+phase);
      transformed.x+=.061*position.y*sin(phase+clock*1.45);
      transformed.z+=.041*position.y*cos(phase*1.5+clock*2.02);
    `,
        )
        .replace(
          '#include <fog_vertex>',
          `
      #include <fog_vertex>
      #ifdef USE_FOG
        vFogDepth*=.82;
      #endif`,
        )
  }
  const geo = m.geometry()
  geo.setAttribute('phase', new T.Float32BufferAttribute(seeds, 1))
  return new T.Mesh(geo, mat)
}
// Fixed world-space emitters where waves break against the outside beam.
// Ballistic drops and a softer envelope share a single time-based pass.
function spray(t: Course) {
  const group = new T.Group()
  let seed = 94832
  const r = () => rnd(++seed)
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...uniforms, res: { value: 700 } },
    vertexShader: `
      uniform float clock,res;
      attribute vec3 arc;
      attribute vec3 params;
      varying float opacity;
      void main(){
        float age=fract(clock*params.x+params.y);
        vec3 p=position+arc*age;
        p.y+=arc.y*(age-2.*age*age);
        vec4 q=viewMatrix*vec4(p,1.);
        opacity=(.47-.23*step(.36,params.z))*smoothstep(.11,.32,age)*(1.-smoothstep(.41,.82,age));
        opacity*=(1.-smoothstep(83.,260.,-q.z))*smoothstep(3.,16.,-q.z);
        gl_Position=projectionMatrix*q;
        gl_PointSize=clamp(res*params.z*(.62+age)/max(.11,-q.z),.65,74.);
      }`,
    fragmentShader: `varying float opacity;uniform float night;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=length(p*vec2(1.33,1.));
        gl_FragColor=vec4(mix(vec3(.886,.995,.985),vec3(.4,.738,1.),night),opacity*(1.-.49*night)*(1.-smoothstep(.14,1.,r)));
      }`,
  })
  for (let start = 0; start < t.length; start += 365) {
    const verts: number[] = [],
      arcs: number[] = [],
      params: number[] = []
    for (let s = start + 7; s < Math.min(start + 365, t.length); s += 24 + 27 * r()) {
      const p = t.at(s)
      if (!t.crossings.some((g) => s > g.s - 36 && s < g.end + 36) && t.cal.active > 52) continue
      if (p.y > 13 && !t.crossings.some((b) => s > b.s && s < b.end)) continue
      for (const j of [-1, 1]) {
        if (r() > 0.76) continue
        const a = offset(p, 10.23 * j, 1)
        if (t.towers.some((b) => Math.abs(a.x - b.x) < b.dx + 12 && Math.abs(a.z - b.z) < b.dz + 12))
          continue
        const freq = 0.39 + r() * 0.29,
          phase = r(),
          height = p.y + 1.84 + r() * 1.41
        for (let k = 0; k < 128; k++) {
          const breadth = r() - 0.5
          const v = offset(p, j * (9.41 + r() * 1.21), 0, breadth * 5)
          const h = height * (1.02 - 0.9 * breadth * breadth + (0.5 - r()) * 0.31),
            size = r() > 0.41 ? 0.049 + 0.101 * r() : 0.21 + r() * 0.62
          const x = breadth * 6,
            z = j * (2.3 + 4 * r())
          verts.push(v.x, 2.12, v.z)
          arcs.push(
            x * Math.cos(p.yaw) - z * Math.sin(p.yaw),
            2 * h,
            x * Math.sin(p.yaw) + z * Math.cos(p.yaw),
          )
          params.push(freq, phase + r() * 0.12 + 0.23 * Math.abs(breadth), size)
        }
      }
    }
    if (verts.length) {
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
      geo.setAttribute('arc', new T.Float32BufferAttribute(arcs, 3))
      geo.setAttribute('params', new T.Float32BufferAttribute(params, 3))
      geo.computeBoundingSphere()
      geo.boundingSphere!.radius += 24
      const mesh = new T.Points(geo, mat)
      mesh.userData.start = start
      group.add(mesh)
    }
  }
  const update = (s: number, height: number) => {
    mat.uniforms.res.value = height
    for (const batch of group.children)
      batch.visible = s - batch.userData.start < 424 && batch.userData.start - s < 208
  }
  return { group, update }
}
export function coast(t: Course) {
  const group = new T.Group(),
    hills = headlands(),
    boats = fleet(t),
    surf = spray(t)
  if (stations(t).length) hills.root.add(lighthouses(t))
  const birds = terns(t)
  if (birds) group.add(birds)
  group.add(hills.root, boats, surf.group)
  const update = (k: number, s: number, h: number, reduced: boolean, high: boolean) => {
    group.visible = k > 0.57
    hills.level(high)
    hills.root.scale.y = Math.max(0.0001, smooth(0.52, 0.95, k))
    hills.root.position.y = -15 * (1 - smooth(0.57, 0.76, k))
    boats.scale.y = Math.max(0.0001, smooth(0.57, 0.89, k))
    surf.group.visible = !reduced && k > 0.98
    if (birds) birds.visible = !reduced && k > 0.98
    surf.update(s, h)
  }
  return { group, update }
}
