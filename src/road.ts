import * as T from 'three'
import { HALF, offset, type Course, type Knot } from './course.ts'
import { GRID_BACK } from './drive.ts'
import { MeshBuilder } from './mesh.ts'
import { uniforms, common } from './sea.ts'
import type { TrackLights } from './lighting.ts'
const trackShader = `
varying vec3 road;
uniform float extent;
float mark(float phase,float width){
  float w=min(.45,fwidth(phase)*.46);
  return (1.-smoothstep(width-w,width+w+.0001,abs(fract(phase+.5)-.5)))*(1.-smoothstep(.24,.45,w));
}
vec3 tar(float sun){
  float x=road.x,s=road.y,k=road.z,edge=abs(x);
  float view=max(fwidth(s),fwidth(x));
  float detail=1.-smoothstep(.16,.83,view);
  vec2 uv=vec2(x,s);
  float fleck=texture2D(noiseMap,uv*.28).r-.5;
  vec4 aggregate=texture2D(noiseMap,uv*.066)-.5;
  float rough=texture2D(noiseMap,uv*.015).b-.5;
  float dirt=texture2D(noiseMap,uv*.067*vec2(1.,.017)).g;
  float grain=aggregate.g*.11+aggregate.r*.101+fleck*.23;
  float patina=texture2D(noiseMap,uv*.032).a;
  float tar=.307+grain+rough*.098+(dirt-.5)*.102+patina*.021;
  // Worn lines on the racing surface follow the local apex.
  float racing=x-clamp(k*431.,-4.,4.);
  float worn=exp(-pow(abs(racing)*.37,2.));
  float smear=texture2D(noiseMap,vec2(x*.141,s*.00094)).b;
  float cuts=texture2D(noiseMap,vec2(x*.51,s*.00053)).r;
  float tire=exp(-pow(abs(abs(racing)-.918)*1.94,2.));
  tar-=worn*(.019+smear*.041)+tire*(.016+.036*cuts);
  tar-=mark(x/5.4+.5,.002)*.051;
  tar-=mark(s/24.,.0013)*.094;
  tar-=.049*smoothstep(6.15,8.55,edge);
  vec3 bitumen=vec3(.91,.955,.97)*tar;
  float dash=1.-smoothstep(.14,.159,abs(fract(s/14.)-.5));
  bitumen=mix(bitumen,vec3(.848,.845,.765)+grain,.39*dash*(1.-smoothstep(.032,.046+fwidth(x),edge)));
  float halo=1.-smoothstep(0.,.38,abs(edge-6.912));
  bitumen=mix(bitumen,vec3(.94,.955,.81)+grain,smoothstep(6.72,6.76,edge)*(1.-smoothstep(6.93,6.96,edge)));
  bitumen=mix(bitumen,vec3(.016,.59,.437)+grain*.59,smoothstep(6.996,7.03,edge));
  bitumen=mix(bitumen,vec3(.087,.281,.233)+grain,smoothstep(8.34,8.39,edge));
  bitumen=mix(bitumen,vec3(.71,.94,.373)+grain,step(8.45,edge)*step(edge,8.54));
  bitumen-=.026*mark(s/5.99,.027)*step(7.,edge);
  float flag=max(abs(s-extent),0.);
  if(flag<1.68||abs(s-3.4)<.25){
    float check=mod(floor(x*1.44)+floor((s-extent)*1.44),2.);
    float line=flag<=1.38?check:1.;
    bitumen=mix(vec3(.089,.102,.092),vec3(1.,.978,.875),line)+grain;
  }
  if(s>-4.&&s<1.5){
    float box=step(1.32,edge)*step(edge,1.451)*step(.88,abs(s))+
      step(edge,1.45)*step(1.368,s);
    bitumen=mix(bitumen,vec3(1.,.98,.846)+grain,sat(box));
  }
  // Hatched apron starts just behind the rear wing at the grid limit.
  // The stripes stay visible in the mirror as the car comes to rest.
  float apron=${(GRID_BACK - 2.9).toFixed(2)}-s;
  if(apron>0.&&apron<15.&&edge<6.93){
    float border=1.-step(.32,min(apron,15.-apron));
    float stripe=mark((apron+.72*edge)/2.55,.093);
    vec3 white=vec3(.997,.965,.826);
    vec3 coral=vec3(1.,.299,.107);
    bitumen=mix(bitumen*.81,mix(white,coral,border)+grain,max(border,stripe)*.9);
  }
  vec3 light=vec3(.698,.799,.877)+vec3(.574,.466,.275)*sun;
  vec3 col=bitumen*light;
  col+=vec3(.028,.033,.028)*smoothstep(.05,.26,view);
  col*=1.-.35*pow(edge/8.8,12.);
  if(night>0.){
    // Light gathers in the damp aggregate, especially along the shoulder.
    float pools=spill.x*exp(-.018*(x+5.)*(x+5.))+spill.y*exp(-.018*(x-5.)*(x-5.));
    vec3 overhead=vec3(.827,.684,.481)*pools+vec3(.291,.699,.178)*spill.z+vec3(.351,.584,.771)*spill.w;
    vec3 blue=bitumen*(vec3(.281,.348,.511)+overhead)+vec3(.007,.016,.034);
    float verge=smoothstep(5.9,8.83,edge);
    blue+=vec3(.022,.134,.176)*verge*(.643+patina);
    blue+=vec3(.293,.404,.387)*halo;
    blue+=vec3(.38,.764,.152)*spill.z*(.079+.26*verge)*(.69+aggregate.g);
    blue+=vec3(.078,.275,.35)*spill.w*(.11+.26*verge);
    blue+=vec3(.68,.124,.069)*mark(s/11.,.034)*verge*step(8.,edge);
    col=mix(col,blue,night);
  }
  return clamp(col,0.,1.);
}
`
const wallShader = `
varying vec3 road;
vec3 wall(float sun){
  float s=road.y,h=road.x;
  vec3 concrete=mix(vec3(.893,.849,.743),vec3(.622,.671,.612),pow(1.-sat(h),3.));
  float dirt=texture2D(noiseMap,vec2(s*.023,h*.245)).g-.5;
  float marks=texture2D(noiseMap,vec2(s*.033,h*.08)).b-.5;
  float moss=texture2D(noiseMap,vec2(s*.035,h*.64)).a;
  float section=floor(s/4.5);
  float crack=abs(fract(s/4.5)-.5);
  concrete+=.072*(hash(vec2(section,1.))-.5);
  concrete+=dirt*.16+marks*.13;
  if(mod(section,7.)<2.)concrete=mix(concrete,vec3(.063,.276,.237),.91);
  if(h<.135)concrete*=.55;
  if(h>.72){
    float curve=sin((h-.718)*34.);
    concrete=mix(vec3(.106,.235,.23),vec3(.449,.558,.505),curve*.47+.52)+dirt*.13;
  }
  concrete*=.72+.28*smoothstep(.001,.009,min(crack,.5-crack));
  concrete*=.68+.32*smoothstep(0.,.54,h);
  concrete*=vec3(.746,.81,.817)+sun*vec3(.5,.359,.225);
  if(night>0.){
    vec3 wash=vec3(.23,.29,.46)+vec3(.49,.424,.233)*(spill.x+spill.y)+vec3(.266,.501,.066)*spill.z+vec3(.134,.321,.381)*spill.w;
    float rail=smoothstep(.04,.112,h)*(1.-smoothstep(.142,.163,h));
    vec3 stripe=mix(vec3(.137,.877,.977),vec3(.729,1.,.15),spill.z);
    vec3 led=stripe*(rail*.75+.19*exp(-6.*abs(h-.14)));
    concrete=mix(concrete,concrete*wash+led,night);
  }
  return concrete;
}
`
function surface(wall: boolean, t: Course) {
  const mat = new T.MeshLambertMaterial({ side: T.DoubleSide })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { extent: { value: t.length } })
    s.vertexShader =
      'attribute float bend;attribute vec3 rail;attribute vec4 pool;varying vec4 spill;uniform float morph; varying vec3 road;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nspill=pool;road=vec3(uv,bend); transformed-=rail*(1.-smoothstep(.078,.488,morph));',
      )
    s.fragmentShader =
      'varying vec4 spill;uniform float morph,wetMask;\n' +
      common +
      (wall ? wallShader : trackShader) +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float sun=sat(length(reflectedLight.directDiffuse)*1.47);
      vec3 paint=${wall ? 'wall' : 'tar'}(sun);
      paint=mix(vec3(.969,.224,.098),paint,smoothstep(.185,.518,morph));
      outgoingLight=pow(paint,vec3(2.2));
      #include <opaque_fragment>
      ${wall ? '' : 'if(wetMask>.5)gl_FragColor.a=.01;'}
    `,
      )
  }
  mat.customProgramCacheKey = () => (wall ? 'rail' : 'asphalt')
  return mat
}
function band(points: Knot[], side: number, mat: T.Material, spill: T.BufferAttribute) {
  const m = new MeshBuilder(),
    bend: number[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (side) {
      m.normal.set(Math.sin(p.yaw) * side, 0, -Math.cos(p.yaw) * side)
      m.point(offset(p, side * HALF), 0, p.s)
      m.point(offset(p, side * HALF, 1.14), 1.14, p.s)
    } else {
      m.normal
        .set(
          -p.grade * Math.cos(p.yaw) + p.bank * Math.sin(p.yaw),
          1,
          -p.grade * Math.sin(p.yaw) - p.bank * Math.cos(p.yaw),
        )
        .normalize()
      m.point(offset(p, -HALF), -HALF, p.s)
      m.point(offset(p, HALF), HALF, p.s)
    }
    bend.push(p.k, p.k)
    const j = 2 * i
    if (i) m.indices.push(j - 2, j - 1, j + 1, j - 2, j + 1, j)
  }
  const geo = m.geometry()
  const margins = points.flatMap((p) =>
    [side || -1, side || 1].flatMap((j) => {
      const q = offset(p, j * HALF)
      return [q.x - p.x, q.y - p.y, q.z - p.z]
    }),
  )
  geo.setAttribute('rail', new T.Float32BufferAttribute(margins, 3))
  geo.setAttribute('pool', spill)
  geo.setAttribute('bend', new T.Float32BufferAttribute(bend, 1))
  const mesh = new T.Mesh(geo, mat)
  mesh.receiveShadow = true
  return mesh
}
export function road(t: Course, lights: TrackLights) {
  const group = new T.Group()
  const knots = [t.at(-178), t.at(-37), ...t.knots, t.at(t.length + 142)]
  const asphalt = surface(false, t),
    wall = surface(true, t)
  const spill = new T.Float32BufferAttribute(
    knots.flatMap((p) => {
      const pool = [0, 1, 2, 3].map((i) => lights.sample(p.s, i))
      return [...pool, ...pool]
    }),
    4,
  )
  group.add(band(knots, 0, asphalt, spill), band(knots, -1, wall, spill), band(knots, 1, wall, spill))
  const deck = new MeshBuilder(),
    rails = new MeshBuilder(),
    support = new MeshBuilder(),
    bar = new MeshBuilder()
  for (let i = 1; i < knots.length; i++) {
    const a = knots[i - 1],
      b = knots[i]
    deck.material(0x102e2d).strip(a, b, -9.3, 9.3, -1.27)
    for (const j of [-1, 1]) {
      const x = j * HALF
      const light = i % 6 === 0
      const curb = Math.abs(a.k) > 0.00265 || a.s < 39 || a.s > t.length - 36
      if (curb) {
        rails.material((i >> 1) % 2 ? 0xff4723 : 0xfff8d8)
        rails.strip(a, b, 7.08 * j, 7.31 * j, 0.012, 0.088)
        rails.strip(a, b, 7.31 * j, 7.98 * j, 0.088, 0.071)
        rails.material(0x414238).strip(a, b, 7.98 * j, 8.06 * j, 0.071, 0.013)
      }
      deck.material(0x98a896).strip(a, b, x, j * 9.26, 1.14)
      deck.material(0xcccfab).strip(a, b, j * 9.26, j * 9.26, 1.14, -0.47)
      deck.material(0x245352).strip(a, b, j * 9.26, j * 9.3, -0.47, -1.27)
      if (i % 2 === 0) {
        const q = knots[i - 2]
        rails.material(0x1d3939).strip(q, b, x, x, 0.712, 0.816)
        rails.material(0xe6f6cb).strip(q, b, j * 8.782, j * 8.782, 1.03, 1.068)
      }
      if (light) {
        bar.material(0x143235).box(offset(b, j * 9, 1.16), 0.22, 0.35, 0.43, b.yaw)
        bar
          .material(i % 24 === 0 ? 0xff4b11 : 0xe9fd98)
          .box(offset(b, j * 8.78, 1.177), 0.134, 0.106, 0.086, b.yaw)
      }
    }
  }
  for (let s = -159; s < t.length + 141; s += 38) {
    if (t.crossings.some((g) => g.s < s && g.end > s)) continue
    const p = t.at(s)
    support.material(0xcac5ab)
    support.box(offset(p, 0, -p.y * 0.5 - 0.5), 3.6, p.y, 3.8, p.yaw)
    support.box(offset(p, 0, -p.y + 0.2), 6, 1.42, 6, p.yaw)
    support.material(0x4a6456).box(offset(p, 0, -p.y + 1.03), 5.38, 0.31, 5.38, p.yaw)
    for (const j of [-1, 1]) {
      support.material(0xe3d7bb).beam(offset(p, 0, -4.8), offset(p, j * 6.5, -1.5), 1.65, 6, 1.22)
    }
  }
  const deckMesh = deck.mesh(),
    railMesh = rails.mesh(),
    supports = support.mesh(),
    reflectors = bar.mesh(new T.MeshBasicMaterial({ vertexColors: true }))
  deckMesh.castShadow = true
  const dress = new T.Group()
  dress.name = 'furniture'
  dress.add(deckMesh, railMesh, supports, reflectors)
  group.add(dress)
  return group
}
