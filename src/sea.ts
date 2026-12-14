import * as T from 'three'
import { clamp, rnd, smooth, mix } from './calendar.ts'
import type { Course } from './course.ts'
import { stations } from './beacons.ts'
// Tileable noise atlas. Each channel has its own frequency distribution.
function noiseData() {
  const n = 512,
    buf = new Uint8Array(n * n * 4)
  const seed = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) seed[i] = rnd(i * 137 + 191)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const f = (k: number) => {
        let x = i / k,
          y = j / k,
          b = n / k
        let u = Math.floor(x),
          v = Math.floor(y)
        x = smooth(0, 1, x - u)
        y = smooth(0, 1, y - v)
        const p = (a: number, c: number) => seed[((u + a) % b) + ((v + c) % b) * n]
        return mix(mix(p(0, 0), p(1, 0), x), mix(p(0, 1), p(1, 1), x), y)
      }
      let m = j * n + i
      buf[m * 4] = seed[m] * 255
      buf[m * 4 + 1] = (f(4) * 0.46 + f(2) * 0.34 + seed[m] * 0.2) * 255
      buf[m * 4 + 2] = (f(32) * 0.46 + f(16) * 0.27 + f(8) * 0.15 + f(4) * 0.08 + seed[m] * 0.04) * 255
      buf[m * 4 + 3] = (f(128) * 0.52 + f(64) * 0.31 + f(32) * 0.17) * 255
    }
  const tex = new T.DataTexture(buf, n, n, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}
export const noise = noiseData()
export const sunVector = new T.Vector3(0.78, 0.51, 0.615).normalize()
export const fogColor = new T.Color('#ffefd0')
export const common = `
uniform sampler2D noiseMap;
uniform vec3 solar;
uniform float clock;
uniform float night;
const vec3 lunar=vec3(.9567,.2393,-.1653);
float sat(float v){return clamp(v,0.,1.);}
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec3 atmosphere(vec3 r){
  float mu=sat(dot(r,solar));
  vec3 high=vec3(.12,.48,.81);
  vec3 middle=vec3(.47,.802,.929);
  vec3 horizon=mix(vec3(1.,.955,.8),vec3(1.,.832,.56),pow(mu,5.));
  float t=sat(r.y);
  vec3 air=mix(horizon,mix(middle,high,pow(t,.58)),smoothstep(-.052,.38,t));
  vec2 p=r.xz/(.1+t)*.34;
  float clouds=texture2D(noiseMap,p*vec2(.62,.87)+.023).b;
  clouds+=texture2D(noiseMap,p*.24).a*.76;
  air=mix(air,vec3(1.,.988,.906),smoothstep(.844,1.09,clouds)*smoothstep(.028,.185,t)*.68);
  air+=vec3(1.,.73,.38)*(.14*pow(mu,6.)+.52*pow(mu,28.)+.75*pow(mu,190.)+.6*pow(mu,780.));
  air=mix(air,vec3(1.0,.995,.86),smoothstep(.99937,.9995,mu));
  air=min(vec3(1.),air);
  if(night>.0){
    float sunset=pow(sat(dot(r,vec3(.882,.04,.47))),6.);
    vec3 dawn=mix(vec3(.367,.392,.632),vec3(1.,.493,.316),sunset);
    vec3 dusk=mix(dawn,vec3(.136,.183,.402),smoothstep(-.056,.32,t));
    dusk=mix(dusk,vec3(.015,.032,.117),smoothstep(.12,.7,t));
    // Sparse star field on the unit sphere, with pixel-sized cores.
    vec2 sky=(r.xy/(1.+abs(r.z)))*149.;
    float star=hash(floor(sky));
    float seed=length(fract(sky)-.5);
    dusk+=step(.984,star)*(1.-smoothstep(.02,.169,seed))*smoothstep(.106,.42,t)*(.37+.37*hash(floor(sky)+7.));
    dusk=mix(dusk,vec3(.302,.324,.567)+vec3(.344,.121,.016)*sunset,smoothstep(.872,1.107,clouds)*smoothstep(.039,.25,t)*.59);
    vec3 delta=r-normalize(lunar);
    float d=length(delta);
    dusk+=vec3(.33,.434,.776)*(.71*exp(-d*15.)+.61*exp(-d*32.));
    float crater=texture2D(noiseMap,delta.yz*3.3).b;
    dusk=mix(dusk,vec3(1.,.943,.831)*(.81+.32*crater),1.-smoothstep(.033,.0345,d));
    air=mix(air,dusk,night);
  }
  return air;
}
`
export const uniforms = {
  noiseMap: { value: noise },
  solar: { value: sunVector },
  clock: { value: 0 },
  morph: { value: 0 },
  haze: { value: 0 },
  night: { value: 0 },
  wetMask: { value: 0 },
}
export function lighting() {
  // Procedural environment for polished bodywork, glass and anodized metal.
  const w = 512,
    h = 256
  const buf = new Uint16Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let i = 0; i < w; i++) {
      const j = (y * w + i) * 4,
        lat = ((y + 0.5) / h - 0.5) * Math.PI,
        lng = ((i + 0.5) / w - 0.5) * 2 * Math.PI
      const ray = new T.Vector3(Math.cos(lng) * Math.cos(lat), Math.sin(lat), Math.sin(lng) * Math.cos(lat))
      const city = rnd(i >> 3) * 0.65 + 0.012
      const color =
        ray.y < 0 ? [0.085, 0.088, 0.104] : ray.y < city ? [0.05, 0.184, 0.15] : [0.91, 1.12, 1.19]
      const sun = clamp(ray.dot(sunVector)),
        disk = 6 * sun ** 30 + 56 * sun ** 670
      const bar = (ray.y > 0 && ray.y < 0.08) || (Math.abs(ray.z) < 0.05 && ray.y > 0) ? 1.3 : 0
      for (let c = 0; c < 3; c++)
        buf[j + c] = T.DataUtils.toHalfFloat(color[c] + bar + disk * [1, 0.78, 0.56][c])
      buf[j + 3] = T.DataUtils.toHalfFloat(1)
    }
  const tex = new T.DataTexture(buf, w, h, T.RGBAFormat, T.HalfFloatType)
  tex.mapping = T.EquirectangularReflectionMapping
  tex.needsUpdate = true
  return tex
}
// Orthographic plan of the quays. The red channel is the convex hull
// swept by each tower on the sea at this sun angle. The other channels
// mark the breakwater edge and shallow water. This one static texture
// also supplies contact shadows when planar reflections are disabled.
function waterline() {
  const map = document.createElement('canvas')
  map.width = 3072
  map.height = 576
  const g = map.getContext('2d', { alpha: false })!
  const texture = new T.CanvasTexture(map)
  texture.flipY = false
  const draw = (t: Course) => {
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#000'
    g.fillRect(0, 0, map.width, map.height)
    g.translate(map.width * 0.5, map.height * 0.5)
    g.scale(9 / 16, 9 / 16)
    const { x, y, z } = sunVector
    const occlusion = new Path2D(),
      shores = new Path2D(),
      road = new Path2D()
    for (const b of stations(t)) {
      shores.moveTo(b.x + 43 * b.scale, b.z)
      shores.ellipse(b.x, b.z, 43 * b.scale, 34 * b.scale, 0, 0, 2 * Math.PI)
      const ex = b.x - (b.scale * 76 * x) / y,
        ez = b.z - (b.scale * 76 * z) / y
      occlusion.moveTo(b.x - 10, b.z + 7)
      occlusion.lineTo(ex - 5, ez + 5)
      occlusion.lineTo(ex + 5, ez - 5)
      occlusion.lineTo(b.x + 10, b.z - 7)
      occlusion.closePath()
    }
    for (const b of t.towers) {
      const dx = b.dx + 1.48,
        dz = b.dz + 1.48
      const ex = b.x - (b.h * x) / y,
        ez = b.z - (b.h * z) / y
      occlusion.moveTo(ex - dx, ez - dz)
      occlusion.lineTo(ex + dx, ez - dz)
      occlusion.lineTo(b.x + dx, b.z - dz)
      occlusion.lineTo(b.x + dx, b.z + dz)
      occlusion.lineTo(b.x - dx, b.z + dz)
      occlusion.lineTo(ex - dx, ez + dz)
      occlusion.closePath()
      shores.rect(b.x - dx, b.z - dz, 2 * dx, 2 * dz)
    }
    for (const [i, p] of t.knots.entries()) {
      if (i % 3 === 0) road.lineTo(p.x - (x * p.y) / y, p.z - (z * p.y) / y)
    }
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.fillStyle = '#f00'
    g.fill(occlusion)
    g.strokeStyle = '#f00'
    g.lineWidth = 18
    g.stroke(road)
    g.globalCompositeOperation = 'lighter'
    for (const [d, color] of [
      [51, '#000024'],
      [32, '#00003b'],
      [15, '#00416c'],
      [5, '#00b700'],
    ] as const) {
      g.lineWidth = d
      g.strokeStyle = color
      g.stroke(shores)
    }
    texture.needsUpdate = true
  }
  return { texture, draw }
}
export function ocean(gridColor: T.Color) {
  // The sky and water shaders write sRGB directly as the calendar rises.
  const surface = { ...uniforms, gridColor: { value: gridColor.clone().convertLinearToSRGB() } }
  const atlas = waterline()
  const reflection = new T.WebGLRenderTarget(800, 460, { depthBuffer: true, stencilBuffer: false })
  reflection.texture.colorSpace = T.SRGBColorSpace
  const mirrorCamera = new T.PerspectiveCamera(),
    reflect = { value: 0 }
  const sky = new T.Mesh(
    new T.SphereGeometry(8700, 40, 18),
    new T.ShaderMaterial({
      depthWrite: false,
      side: T.BackSide,
      uniforms: surface,
      vertexShader: `varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}`,
      fragmentShader:
        common +
        `
      varying vec3 ray;uniform float morph;uniform vec3 gridColor;
      void main(){
        vec3 r=normalize(ray);
        vec3 air=atmosphere(r);
        if(r.y<.005)air=mix(mix(vec3(.945,.924,.767),vec3(.378,.421,.61),night),air,smoothstep(-.02,.005,r.y));
        gl_FragColor=vec4(mix(gridColor,air,smoothstep(.01,.62,morph)),1.);
      }`,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = 200
  const sea = new T.Mesh(
    new T.PlaneGeometry(36000, 26000),
    new T.ShaderMaterial({
      uniforms: {
        ...surface,
        mirror: { value: reflection.texture },
        coastline: { value: atlas.texture },
        screenSize: { value: new T.Vector2() },
      },
      vertexShader: `
      varying vec3 wp;
      void main(){vec4 p=modelMatrix*vec4(position,1.);wp=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader:
        common +
        `
      uniform vec2 screenSize;uniform float morph,reflectionGain,haze;
      uniform vec3 gridColor;
      uniform sampler2D mirror,coastline;
      varying vec3 wp;
      void main(){
        vec3 eye=cameraPosition-wp;
        float dist=length(eye);
        vec3 V=eye/dist;
        vec2 q=wp.xz;
        vec3 shore=texture2D(coastline,vec2(.5)+q*vec2(.00018310546875,.0009765625)).rgb;
        float growth=smoothstep(.3,.87,morph);
        float shade=shore.r*growth;
        float aerial=smoothstep(88.,880.,cameraPosition.y);
        float b=texture2D(noiseMap,q*.0014).b;
        vec2 p=q*vec2(.012,.021);
        vec3 n1=texture2D(noiseMap,p+vec2(.007,-.004)*clock).gbb-.5;
        vec3 n2=texture2D(noiseMap,p.yx*1.97+vec2(-.003,.026)*clock).bgb-.5;
        vec2 n=n1.xy*.44+n2.xy*.29;
        n+=.11*(texture2D(noiseMap,p*5.+vec2(.031,.019)*clock).gg-.5);
        vec3 N=normalize(vec3(n.x,1.,n.y));
        vec3 R=reflect(-V,N);
        vec3 base=mix(vec3(.014,.308,.426),vec3(.123,.811,.728),b);
        base=mix(base,vec3(.085,.758,.691),shore.b*growth*.79);
        vec3 glow=mix(vec3(.64,.919,.95),vec3(1.,.941,.81),pow(sat(dot(R,solar)),6.));
        float fr=.16+.7*pow(1.-sat(dot(N,V)),3.);
        vec2 uv=gl_FragCoord.xy/screenSize;
        vec2 wobble=n*vec2(.13,.32)*mix(.21,1.,smoothstep(.07,.35,V.y))*(1.-aerial*.76);
        vec3 mirrorCol=texture2D(mirror,clamp(vec2(uv.x,1.-uv.y)+wobble,.003,.997)).rgb;
        mirrorCol=pow(max(mirrorCol,vec3(0.)),vec3(.4545));
        vec3 foam=mix(base,glow,fr*.84);
        float k=reflectionGain*(1.-smoothstep(.78,.99,uv.y))*(1.-aerial*.48);
        foam=mix(foam,mix(base*vec3(.52,.68,.84),mirrorCol,.375+.475*fr),k);
        foam*=mix(vec3(1.),vec3(.48,.63,.76),shade);
        float breakwater=smoothstep(.356,.671,n1.y+b+abs(n2.x)*.61);
        foam=mix(foam,vec3(.67,.982,.921),breakwater*shore.g*growth*.765);
        float whitecap=smoothstep(.134,.157,n.y+.47*n.x+.23*(b-.46));
        foam=mix(foam,vec3(.845,.99,.923),whitecap*(1.-smoothstep(85.,340.,dist))*.58);
        float sun=pow(sat(dot(R,solar)),270.);
        float spark=pow(sat(dot(R,solar)),1600.);
        foam+=vec3(1.,.91,.65)*(sun*1.25+spark*2.6)*(1.-shade*.98);
        foam+=.22*n.x;
        float mist=1.-exp(-pow(dist*mix(.000084,.00092,haze),1.45));
        if(isOrthographic){
          mist=.03;
          foam=mix(base,vec3(.047,.361,.435),.49)+n.x*.083;
        }
        foam=mix(foam,vec3(.982,.925,.776),mist);
        if(night>.0){
          vec3 blue=base*vec3(.22,.205,.354);
          vec3 lights=mix(vec3(.313,.367,.62),vec3(.92,.391,.27),pow(sat(dot(R,vec3(.882,.04,.47))),6.));
          blue=mix(blue,mix(lights,mirrorCol,k),fr*.85+.045);
          blue*=1.-shade*.39;
          blue+=vec3(.13,.54,.691)*breakwater*shore.g*growth*.715;
          blue+=vec3(.056,.156,.294)*whitecap*(1.-smoothstep(79.,342.,dist));
          blue+=vec3(.879,.899,1.)*pow(sat(dot(R,normalize(lunar))),499.)*1.25*(1.-shade);
          foam=mix(foam,mix(blue,vec3(.292,.31,.525),mist),night);
        }
        gl_FragColor=vec4(mix(gridColor,foam,smoothstep(0.,.48,morph)),1.);
      }`,
    }),
  )
  sea.material.uniforms.reflectionGain = reflect
  sea.rotation.x = -Math.PI / 2
  sea.position.y = -0.08
  sea.renderOrder = 100
  function draw(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    high: boolean,
    output?: T.WebGLRenderTarget,
  ) {
    sky.position.copy(camera.position)
    const f = uniforms.morph.value
    sea.visible = f > 0
    sky.visible = f > 0
    renderer.getDrawingBufferSize(sea.material.uniforms.screenSize.value)
    reflect.value = 0
    if (f > 0.28 && high) {
      const h = Math.floor(832 / camera.aspect)
      if (reflection.height !== h) reflection.setSize(832, h)
      const c = mirrorCamera
      c.copy(camera)
      const target = camera.getWorldDirection(new T.Vector3()).add(camera.position)
      const u = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
      u.y *= -1
      c.position.y *= -1
      target.y *= -1
      c.up.copy(u).negate()
      c.lookAt(target)
      sky.position.copy(c.position)
      sea.visible = false
      renderer.setRenderTarget(reflection)
      renderer.render(scene, c)
      renderer.setRenderTarget(null)
      sky.position.copy(camera.position)
      sea.visible = true
      reflect.value = smooth(0.28, 0.6, f)
    }
    renderer.setRenderTarget(output ?? null)
    renderer.render(scene, camera)
  }
  return { sky, sea, draw, load: atlas.draw }
}
