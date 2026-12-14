import * as T from 'three'
import { clamp } from './calendar.ts'
import type { World } from './world.ts'

// A second view of the same GLB. The studio rig never turns the actual race
// wheels or changes the active race camera. Only draw on interaction.
const paint = `
varying vec3 paint,point,vNormal,finish;
varying float occlusion;
uniform float dusk;
float sat(float x){return clamp(x,0.,1.);}
float sq(float a){return a*a;}
vec3 glossy,light,N,R;
float blur;
void strip(vec3 pos, vec2 size, vec3 power){
  vec3 toLamp=pos-point;
  float inv=inversesqrt(dot(toLamp,toLamp));
  vec3 L=toLamp*inv;
  vec3 U=normalize(cross(L,vec3(0.,1.,0.)));
  vec3 V=cross(U,L);
  vec2 aperture=.5*inv*size;
  vec2 q=abs(vec2(dot(R,U),dot(R,V)));
  vec2 d=max(q-aperture,vec2(0.));
  float cosA=sat(dot(L,R));
  float box=exp(-dot(d,d)/sq(blur))*cosA*cosA;
  vec2 energy=aperture/(aperture+blur*1.2);
  float diffuse=sat(.025+.965*dot(N,L));
  light+=power*diffuse*inv*inv;
  glossy+=power*box*energy.x*energy.y/(.01+.26*size.x*size.y);
}
vec3 mapColor(vec3 c){
  float m=max(max(c.r,c.g),c.b);
  if(m<.785)return c;
  float shoulder=1.-.046225/(m-.57);
  return mix(c*shoulder/m,vec3(shoulder),.095*(m-shoulder)/(1.+.095*(m-shoulder)));
}
float noise(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
void main(){
  N=normalize(vNormal)*(gl_FrontFacing?1.:-1.);
  vec3 E=normalize(cameraPosition-point);
  R=reflect(-E,N);
  vec3 base=paint;
  float rubber=step(.61,finish.x);
  float tire=step(.61,finish.x)*(1.-step(.65,finish.x));
  float coat=step(.54,paint.r)*(1.-step(.19,paint.g));
  float carbon=step(.355,finish.x)*(1.-step(.37,finish.x));
  float metal=finish.y;
  float rough=finish.x;
  float grain=noise(gl_FragCoord.xy)-.5;
  float stripe=sin(point.z*1689.)*smoothstep(.006,.001,fwidth(point.z));
  base=mix(base,vec3(.97,.023,.004),coat);
  base*=1.-.51*tire;
  base*=1.+rubber*grain*.28+tire*stripe*.113;
  rough-=.136*tire;
  rough+=rubber*(.04*grain+.013*stripe);
  blur=max(.039,rough*rough);
  float rim=pow(1.-sat(dot(E,N)),5.);
  float vis=mix(.018,1.,pow(max(.001,occlusion),1.15));
  float horizon=smoothstep(-.032,.18,R.y);
  float sky=sat(.54+.46*N.y);
  glossy=mix(vec3(.028,.021,.016),vec3(.128,.142,.162),horizon);
  light=mix(vec3(.104,.08,.062),vec3(.264,.278,.30),sky);
  strip(vec3(2.75,6.2,-2.25),vec2(5.,.85),vec3(16.,15.5,14.1));
  strip(vec3(-1.,3.95,3.45),vec2(5.5,1.),vec3(30.,30.,27.));
  strip(vec3(1.,1.7,-6.65),vec2(3.75,2.75),vec3(7.,8.,9.));
  strip(vec3(-5.,1.9,-2.8),vec2(2.45,.47),vec3(17.,11.5,7.));
  strip(vec3(5.8,1.26,1.85),vec2(.65,3.6),vec3(8.4,9.4,10.));
  strip(vec3(0.,8.,-.4),vec2(2.75,4.15),vec3(15.,14.,13.));
  strip(vec3(1.34,5.3,3.6),vec2(5.3,.42),vec3(10.,10.,9.9));
  strip(vec3(-.8,6.4,-.02),vec2(4.2,.26),vec3(5.2,4.51,4.3));
  vec3 f0=mix(vec3(.049),base,metal);
  vec3 fresnel=mix(f0,vec3(1.),rim*.91+coat*.018);
  vec3 spec=glossy*fresnel*(1.65-.38*rough);
  vec3 fill=base*(.03+light*vis)*(1.-.64*metal);
  vec3 col=fill+spec*(vis*.91+.09);
  col+=base*finish.z*.49;
  col+=vec3(.03,.023,.014)*pow(sat(dot(R,normalize(vec3(.27,.82,.51)))),15.);
  col+=coat*vec3(.038,0.,0.);
  col+=coat*mix(vec3(.051,.004,0.),vec3(1.),rim*.47)*glossy;
  col*=1.-tire*.39;
  col*=1.+carbon*.102*grain;
  if(dusk>.01){
    float edge=abs(N.z);
    vec3 edgeLight=mix(vec3(.96,.14,.065),vec3(.53,.93,1.),sat(.46-.42*N.x));
    col*=vec3(.56,.55,.72);
    col+=edgeLight*(rim*.38+pow(sat(dot(R,normalize(vec3(.5,.66,.7)))),17.)*.32)*edge;
  }
  gl_FragColor=vec4(mapColor(col),1.);
  #include <colorspace_fragment>
}
`

const load = async () => {
  const [ao, shadow] = await Promise.all([
    fetch('/mare.ao')
      .then((r) => r.arrayBuffer())
      .then((b) => new Uint8Array(b)),
    new T.TextureLoader().loadAsync('/contact.webp'),
  ])
  return { ao, shadow }
}
let maps: ReturnType<typeof load> | undefined
export async function showroom(node: HTMLElement, world: World) {
  const [kit] = await Promise.all([(maps ??= load()), world.cars.ready])
  if (!node.isConnected) return
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(
    (2 * Math.atan((0.378686 * 1058) / 1960) * 180) / Math.PI,
    1960 / 1058,
    0.1,
    50,
  )
  const dusk = { value: world.night ? 1 : 0 }
  const finish = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { dusk },
    vertexShader: `
    attribute vec3 color,surface;
    attribute float shade;
    varying vec3 paint,point,vNormal,finish;
    varying float occlusion;
    void main(){
      paint=color;
      point=(modelMatrix*vec4(position,1.)).xyz;
      vNormal=mat3(modelMatrix)*normal;
      finish=surface;
      occlusion=shade;
      gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
    }`,
    fragmentShader: paint,
  })
  let off = 0
  const parts: T.Mesh[] = []
  const group = new T.Group()
  for (const o of world.cars.playerRig.children as T.Mesh[]) {
    if (!o.geometry?.hasAttribute('surface')) continue
    const geo = o.geometry.clone(),
      n = geo.attributes.position.count
    geo.setAttribute('shade', new T.BufferAttribute(kit.ao.subarray(off, off + n), 1, true))
    off += n
    const m = new T.Mesh(geo, finish)
    if (o.name !== 'Coach') m.position.copy(o.position)
    parts.push(m)
    group.add(m)
  }
  if (off !== kit.ao.length) throw Error('The car lighting data is out of date.')
  scene.add(group)
  const ground = new T.Mesh(
    new T.PlaneGeometry(10, 6.875),
    new T.MeshBasicMaterial({
      transparent: true,
      alphaMap: kit.shadow,
      color: 0x07080b,
      depthWrite: false,
    }),
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
  const surface = renderer.domElement
  surface.setAttribute('aria-hidden', 'true')
  surface.className = 'sculpture'
  node.append(surface)
  const rad = Math.PI / 180
  let az = 54,
    elev = 13
  function render(angle = az, inc = elev) {
    az = angle
    elev = inc
    // As the viewer tips towards plan, dolly back to keep the wings in frame.
    const side = Math.abs(Math.sin(rad * angle)),
      up = Math.sin(rad * inc)
    const dist = 8.7 + 0.39 * clamp((side - 0.85) / 0.14) + Math.max(0, up - 0.25) * (8.3 - 2.6 * side)
    camera.position.set(
      0.04 + dist * Math.cos(rad * angle) * Math.cos(rad * inc),
      0.44 + dist * up,
      -dist * Math.sin(rad * angle) * Math.cos(rad * inc),
    )
    camera.lookAt(0.04, 0.44, 0)
    camera.rotateZ(-1.6 * rad)
    dusk.value = +world.night
    renderer.render(scene, camera)
  }
  function fit() {
    const width = Math.round(Math.min(2000, node.clientWidth * Math.min(2, devicePixelRatio * 1.5)))
    renderer.setSize(width, Math.round((width * 1058) / 1960), false)
    render()
  }
  fit()
  const resize = new ResizeObserver(fit)
  resize.observe(node)
  node.classList.add('loaded')
  return {
    render,
    dispose() {
      resize.disconnect()
      node.classList.remove('loaded')
      for (const m of parts) m.geometry.dispose()
      ground.geometry.dispose()
      ground.material.dispose()
      finish.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      surface.remove()
    },
  }
}
