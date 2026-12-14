import * as T from 'three'
import { rnd } from './calendar.ts'
import { offset, type Course } from './course.ts'
import { uniforms } from './sea.ts'
import { MeshBuilder } from './mesh.ts'

// One flock in the largest bay. On sparse courses there is room for
// smaller groups at the other bends. Circle tangents provide both the
// forward vector and the inward bank, even on a frame-by-frame rewind.
export function terns(t: Course) {
  const m = new MeshBuilder(),
    path: number[] = [],
    seeds: number[] = []
  let seed = 33121
  const random = () => rnd(++seed)
  function flock(s: number, side: number, n: number) {
    const radius = 39 + random() * 15,
      phase = random() * 6.28
    const bridge = t.crossings.some((b) => b.s - 89 < s && s < b.end + 89)
    const p = offset(t.at(s), side * (bridge ? radius + 39 : 53), 0)
    // Keep the whole orbit out of built parcels and the suspension cables.
    if (
      t.towers.some(
        (b) =>
          Math.hypot(Math.max(0, Math.abs(b.x - p.x) - b.dx), Math.max(0, Math.abs(b.z - p.z) - b.dz)) <
          radius + 33,
      )
    )
      return
    for (let i = 0; i < n; i++) {
      const r = radius + random() * 19 - 10,
        k = 1.26 + 0.53 * random()
      const y = Math.max(22, p.y + 13) + random() * 13,
        az = phase + i * 0.136
      const speed = side * (0.304 + random() * 0.024)
      const phase0 = random() * 6.2832
      function a(x: number, h: number, z: number) {
        return { x: p.x + x * k, y: y + h * k, z: p.z + z * k }
      }
      for (const j of [-1, 1]) {
        const shoulder = a(0.09, 0, 0),
          elbow = a(0.22, 0.154, j * 0.42),
          wrist = a(-0.025, 0.12, j * 0.75)
        const tip = a(-0.395, 0.01, j),
          back = a(-0.296, 0.16, j * 0.48),
          rump = a(-0.212, 0, 0)
        m.material(0xe0e8df).face(shoulder, elbow, back, rump)
        m.material(0x8d9ea3).face(elbow, wrist, back, back)
        m.material(0x233840).face(wrist, tip, back, back)
        m.material(0xfdf1d3).face(
          a(0.36, -0.043, 0),
          a(-0.33, -0.078, j * 0.086),
          a(-0.42, 0.015, 0),
          shoulder,
        )
      }
      while (seeds.length < m.positions.length) {
        seeds.push(az, speed, phase0)
        path.push(p.x, p.z, r)
      }
    }
  }
  const bay = t.crossings.reduce<Course['crossings'][number] | undefined>(
    (a, b) => (!a || b.length > a.length ? b : a),
    undefined,
  )
  if (bay && bay.end - bay.s > 183) flock((bay.s + bay.end) * 0.5, -1, 9)
  if (t.cal.active < 94) {
    for (const [i, n] of [615, 1640, 3085, 4260].entries()) flock(n, i % 2 ? -1 : 1, 6)
  }
  if (!seeds.length) return
  const g = m.geometry()
  g.setAttribute('orbit', new T.Float32BufferAttribute(path, 3))
  g.setAttribute('flight', new T.Float32BufferAttribute(seeds, 3))
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { clock: uniforms.clock },
    vertexColors: true,
    vertexShader: `
    uniform float clock;
    attribute vec3 orbit,flight;
    varying vec3 tone;
    void main(){
      float theta=flight.x+flight.y*clock;
      vec2 radial=vec2(cos(theta),sin(theta));
      float dir=sign(flight.y);
      vec2 forward=vec2(-radial.y,radial.x)*dir;
      vec3 q=position;
      vec2 local=q.xz-orbit.xy;
      float fold=sin(12.2*clock+flight.z)*smoothstep(.3,.92,sin(clock*1.21+flight.z));
      float bank=-.32+.225*cos(theta*2.+flight.z);
      q.y+=sin(theta+flight.z)*1.8+abs(local.y)*fold*.48+local.y*bank*dir;
      q.xz=orbit.xy+radial*(orbit.z-local.y*dir)+forward*local.x;
      vec4 mv=viewMatrix*vec4(q,1.);
      gl_Position=projectionMatrix*mv;
      tone=mix(pow(color,vec3(.45))*(.33+.22*max(0.,radial.x*dir)+.17*abs(fold)),vec3(.922,.924,.813),smoothstep(84.,565.,-mv.z));
    }`,
    fragmentShader: `varying vec3 tone;
    void main(){gl_FragColor=vec4(tone,1.);}`,
  })
  g.computeBoundingSphere()
  g.boundingSphere!.radius += 95
  const mesh = new T.Mesh(g, mat)
  mesh.name = 'Seabirds'
  return mesh
}
