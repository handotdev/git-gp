import * as T from 'three'
import { clamp, mix } from './calendar.ts'
import { MeshBuilder, type Point } from './mesh.ts'
import { uniforms } from './sea.ts'

// An atlas in metres along the centreline. Bake the pools from the very
// same fixtures used to build the circuit. Both the tarmac vertices and
// the animated coat on the car can sample it without hundreds of lights.
export class TrackLights {
  readonly group = new T.Group()
  readonly cable = new MeshBuilder()
  private readonly halos = new MeshBuilder()
  private readonly samples: Float32Array
  constructor(length: number) {
    this.samples = new Float32Array((Math.ceil(length) + 220) * 4)
    this.group.name = 'Sodium & LED'
  }
  sample(s: number, channel: number) {
    const f = clamp(s + 100, 0, this.samples.length / 4 - 2),
      idx = 4 * Math.floor(f) + channel
    return mix(this.samples[idx], this.samples[idx + 4], f % 1)
  }
  // 0,1 are the left and right marina lights. 2 is streak green and
  // 3 is the spill of the cable stays and start and finish gantries.
  pool(s: number, channel: number, radius = 10, power = 1) {
    const start = Math.max(0, Math.floor(s + 100 - radius * 2))
    const end = Math.min(this.samples.length / 4, Math.ceil(s + 100 + radius * 2))
    for (let i = start; i < end; i++) {
      const u = (i - s - 100) / radius
      this.samples[4 * i + channel] += power * Math.exp(-1.63 * u * u)
    }
  }
  flare(p: Point, size: number, tint: number) {
    const m = this.halos.material(tint),
      i = m.positions.length / 3
    for (const x of [-size, size]) for (const y of [-size, size]) m.point(p, x, y)
    m.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
  }
  build() {
    const glimmer = this.halos.mesh(
      new T.ShaderMaterial({
        uniforms: { night: uniforms.night },
        blending: T.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        side: T.DoubleSide,
        vertexColors: true,
        forceSinglePass: true,
        vertexShader: `
        varying vec2 halo;
        varying vec3 tint;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.);
          float r=abs(uv.x);
          float d=-mv.z;
          // Keep a minimum core on lights several hundred metres away.
          mv.xy+=uv*(1.+d*.0017);
          mv.z+=min(.52,r*.24);
          halo=sign(uv);
          tint=pow(color,vec3(.4545))*(1.-smoothstep(145.,558.,d));
          gl_Position=projectionMatrix*mv;
        }`,
        fragmentShader: `
        varying vec2 halo;
        varying vec3 tint;
        uniform float night;
        void main(){
          float r=length(halo);
          float bloom=.294*exp(-4.98*r)+.67*exp(-22.*r);
          float flare=.32*exp(-54.*abs(halo.y)-5.4*abs(halo.x));
          gl_FragColor=vec4(tint,night*(bloom+flare)*(1.-smoothstep(.7,1.,r)));
        }`,
      }),
    )
    glimmer.renderOrder = 7
    this.group.add(glimmer)
    if (this.cable.positions.length) {
      const strands = this.cable.mesh(new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
      this.group.add(strands)
    }
  }
}
