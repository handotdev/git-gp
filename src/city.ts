import { district, traceDistrict } from './reflections.ts'
import * as T from 'three'
import { X, Z, BLOCK, type Course } from './course.ts'
import { palette, smooth, mix } from './calendar.ts'
import { MeshBuilder } from './mesh.ts'
import { promenade } from './promenade.ts'
import { uniforms, common } from './sea.ts'
import { rooftops, liftRoof } from './roofs.ts'
import { facades } from './facades.ts'

function silhouette() {
  const scale = 0.5,
    r = 0.074
  const ring: T.Vector3[] = []
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    for (let k = 0; k <= 4; k++) {
      const b = a + (k * Math.PI) / 8
      ring.push(
        new T.Vector3(
          (scale - r) * Math.sign(Math.cos(a + 0.2)) + r * Math.cos(b),
          0,
          (scale - r) * Math.sign(Math.sin(a + 0.2)) + r * Math.sin(b),
        ),
      )
    }
  }
  const m = new MeshBuilder()
  const centre = new T.Vector3(0, 0.5, 0)
  const pt = (i: number, y: number) => ring[i % ring.length].clone().setY(y)
  // The stationary calendar is just the top 20 triangles of each instance.
  for (let i = 0; i < ring.length; i++) m.face(centre, pt(i + 1, 0.5), pt(i, 0.5), centre)
  for (let i = 0; i < ring.length; i++) {
    const levels = [-0.5, 0.08, 0.083, 0.307, 0.31, 0.5]
    for (let j = 1; j < levels.length; j++) {
      m.face(pt(i, levels[j - 1]), pt(i, levels[j]), pt(i + 1, levels[j]), pt(i + 1, levels[j - 1]))
    }
  }
  return m.geometry()
}
// Contracting the upper floors happens inside the validated footprint.
// Both the colour and shadow passes use the same floor plates.
const section = `
attribute vec4 parcelInfo;
uniform float morph;
vec3 profile(vec3 point){
  float kind=mod(parcelInfo.x,5.);
  float w=smoothstep(.08,.92,morph);
  float tier=step(.081,point.y)+step(.309,point.y);
  vec2 signP=sign(point.xz);
  vec2 roundCorner=(point.xz-signP*.426)/.074;
  vec2 rounded=point.xz+(roundCorner-signP)*.243;
  if(kind==1.){
    point.xz*=mix(vec2(1.),vec2(1.-tier*.096,1.-tier*.143),w);
  }
  if(kind==2.){
    point.xz=mix(point.xz,rounded,w);
    point.xz*=1.-w*(.5+point.y)*.137;
  }
  if(kind==3.){
    point.xz=mix(point.xz,rounded,.41*w);
    point.xz*=1.-.08*w*step(.308,point.y);
  }
  return point;
}`
const glass = `
varying vec3 loc,wp,tint,normalW;
varying vec4 parcel;
uniform float morph,haze;
uniform float detailReflections;
${traceDistrict}
float lines(float phase,float width){
  float w=clamp(fwidth(phase),.001,.5);
  float x=abs(fract(phase+.5)-.5);
  return mix(1.-smoothstep(width-w*.5,width+w*.5,x),width*2.,smoothstep(.28,.6,w));
}
vec3 facade(float sun){
  vec3 D=normalize(cameraPosition-wp),N=normalize(normalW);
  float id=parcel.x,level=parcel.w;
  float gap=length(wp-cameraPosition);
  float nearLod=1.-smoothstep(160.,515.,gap);
  float height=loc.y+.5;
  float crest=step(4.5,level);
  vec2 size=parcel.yz,uv=(loc.xz+.5)*size;
  float h=wp.y;
  float kind=mod(id,5.);
  // Dark jade at the foot, sea glass at the crown. Planes stay in the
  // original four contribution bands when viewed from directly overhead.
  float band=sat((level-1.)/3.);
  vec3 low=mix(vec3(.068,.398,.284),vec3(.017,.105,.117),band);
  vec3 high=mix(vec3(.708,.949,.545),vec3(.058,.608,.329),band);
  vec3 jamb=mix(vec3(.903,.978,.667),vec3(.32,.941,.473),band);
  float day=dot(solar,N)*.5+.5;
  float corner=1.-max(abs(N.x),abs(N.z));
  vec3 base=mix(low,high,smoothstep(.0,1.17,height));
  vec3 roof=pow(tint,vec3(.4545));
  if(N.y>.7){
    vec2 inf=(.5-abs(loc.xz))*size;
    float lip=min(inf.x,inf.y);
    vec2 panel=uv*.52;
    vec3 col=mix(roof,vec3(.82,.995,.735),.21+.43*sun);
    col*=.86+.10*texture2D(noiseMap,uv*.01).b;
    col=mix(col,col*.63,max(lines(panel.x,.03),lines(panel.y,.03))*.45);
    col=mix(col,low,smoothstep(.22,.31,lip)*(1.-smoothstep(.56,.92,lip)));
    col=mix(col,jamb,1.-smoothstep(.15,.3,lip));
    if(night>0.){
      vec3 led=mix(vec3(.107,1.,.839),vec3(.822,1.,.149),crest);
      vec3 edgeGlow=led*(.12*exp(-lip*.56)+(1.-smoothstep(.21,.53,lip))*.91);
      col=mix(col,col*vec3(.25,.62,.69)+edgeGlow,night);
    }
    return col;
  }
  bool along=abs(N.x)<abs(N.z);
  float width=along?size.x:size.y;
  float a=along?uv.x:uv.y;
  float edge=min(a,width-a);
  float unit=width/max(4.,ceil(width/(kind<1.?1.61:2.45)));
  float phase=a/unit;
  float floorY=h/(3.38+.16*kind);
  vec2 cell=floor(vec2(phase,floorY));
  float seed=hash(cell+id);
  float stripes=hash(vec2(cell.x,id));
  float row=hash(vec2(cell.y,id+.23));
  vec3 R=reflect(-D,N);
  R.y+=(seed-.5)*.04;
  R.xz+=(stripes-.5)*.012;
  float fres=pow(1.-abs(dot(D,N)),3.);
  float refl=(along?R.x:R.z)/(abs(dot(N,R))+.41);
  float phi=refl*4.7+id;
  float top=hash(vec2(floor(phi),23.4))*.69-.16;
  float skyline=1.-smoothstep(top-.01,top+.01,R.y);
  float shadow=hash(vec2(floor(phi),13.7));
  vec3 env=mix(vec3(.805,.971,.905),vec3(.318,.778,.76),sat(R.y));
  env=mix(env,vec3(.047,.319,.252)*(.49+shadow),skyline);
  env=mix(env,vec3(.21,.789,.609),1.-smoothstep(-.71,-.16,R.y));
  float detail=detailReflections*(1.-smoothstep(172.,344.,gap))*smoothstep(.58,.97,morph)*step(.01,cameraPosition.y);
  if(detail>.01){
    vec3 sky=mix(vec3(.92,.89,.68),vec3(.3,.688,.89),smoothstep(-.08,.72,R.y));
    sky=mix(sky,vec3(.065,.404,.448),1.-smoothstep(-.45,.012,R.y));
    sky+=.29*vec3(1.,.74,.5)*pow(sat(dot(R,solar)),13.);
    env=mix(env,adjacent(wp,R,sky,false),detail);
  }
  float spec=pow(sat(dot(R,solar)),96.);
  float skyL=sat(.19+sun*.84+height*.32);
  vec3 pane=mix(base*vec3(.8,.92,.969),env,.205+.36*fres+detail*.202);
  pane*=vec3(.519,.767,.853)+vec3(.73,.47,.242)*skyL;
  pane+=spec*vec3(1.,.91,.51);
  float occ=1.-.18*(1.-smoothstep(.06,.4,height));
  pane*=occ*(.86+.158*stripes+.08*row+.17*(seed-.5)*nearLod);
  // A shallow second layer behind the glass. Parallax, darker reveals,
  // roller blinds and sunlit ceiling slats break up the large elevations.
  vec2 behind=vec2(phase,floorY)-vec2(along?D.x:D.z,D.y)*(.51/max(.32,abs(dot(D,N))));
  vec2 reveal=abs(fract(behind)-.5);
  float soffit=smoothstep(.352,.438,reveal.y);
  float depth=.157*soffit+.083*smoothstep(.40,.475,reveal.x);
  pane*=1.-depth*nearLod;
  float blinds=lines(behind.y*9.,.16)*smoothstep(.79,.88,row+.34*seed);
  pane+=vec3(.061,.054,.041)*nearLod*blinds;
  float dark=lines(floorY,.118);
  float glint=lines(floorY-.132,.018);
  float strip=lines(phase,.032);
  float skyband=lines(floorY*.145+.19,.036);
  if(kind==1.||kind==3.)pane=mix(pane,low,.54*skyband);
  if(kind==2.){
    float satin=lines(floorY,.071);
    pane=mix(pane,vec3(.888,.924,.768)*(.61+.34*sun),satin*nearLod*.71);
    pane*=vec3(.79,1.,1.07);
  }
  if(kind==4.){
    pane=mix(pane,jamb*(.59+.41*sun),.74*lines(phase*.25,.046));
    pane*=1.-.23*lines(phase*.25-.05,.03);
  }
  if(kind<1.)pane=mix(pane,jamb*.78,.47*lines(phase*.333,.04));
  pane=mix(pane,low*.74,dark*(kind<1.?.27:.58));
  pane=mix(pane,low*.36,strip*.81);
  pane+=vec3(.21,.29,.21)*glint*nearLod;
  // Warm ceiling strips are set back behind the mullions. Use runs of
  // adjacent panes to describe the bays of each floor.
  float bayLight=hash(vec2(floor(cell.x/3.)+id,cell.y));
  float lamp=smoothstep(.74,.86,bayLight)*nearLod;
  float join=1.-smoothstep(.35,.49,reveal.x);
  float lit=lamp*(1.-dark)*(1.-strip)*(1.-.51*soffit);
  float bandLight=lines(behind.y-.725,.025);
  pane=mix(pane,vec3(.99,.93,.675),lit*(.126+join*(.142+.59*bandLight)));
  pane+=.06*nearLod*vec3(.12,.51,.53)*smoothstep(.16,.46,reveal.x);
  float fin=lines(phase*.25,kind>2.?.019:.011);
  pane=mix(pane,jamb*mix(.53,1.,sun),fin*(.32+nearLod*.48));
  float grit=texture2D(noiseMap,vec2(a,h)*.009).b;
  pane+=(grit-.5)*.042;
  float end=1.-smoothstep(.3,1.23,edge);
  pane=mix(pane,high,end*.61);
  pane+=corner*1.6*vec3(.44,.59,.385);
  float trim=smoothstep(.949,.952,height)*(1.-smoothstep(.982,.988,height));
  pane=mix(pane,low,trim);
  pane=mix(pane,mix(jamb,vec3(.88,1.,.21),crest),smoothstep(.98,.991,height));
  pane+=crest*vec3(.67,.78,.111)*lines(phase*.25,.037);
  pane=mix(pane,vec3(.04,.14,.128),.64*(1.-smoothstep(1.2,5.,h)));
  if(night>0.){
    float amber=hash(vec2(floor(cell.x/6.)+id,cell.y*7.312));
    float warm=smoothstep(.542,.75,amber);
    float inhabited=smoothstep(.642,.73,bayLight*.56+row*.31+seed*.13+.04);
    float curtains=1.-.61*soffit-.11*blinds;
    vec3 light=mix(vec3(.549,.869,.944),vec3(1.,.693,.369),warm);
    vec3 interior=light*inhabited*(1.-dark)*(1.-.91*strip)*max(0.,curtains)*(.46+.31*join+.57*bandLight);
    vec3 glazing=pane*vec3(.094,.213,.312)+vec3(.035,.063,.128);
    glazing+=vec3(.207,.205,.387)*fres*(.224+.76*skyL);
    glazing+=vec3(.21,.057,.086)*smoothstep(.012,.51,R.z)*(1.-skyline)*skyL;
    float skylight=lines(floorY*.163+.125,.0067);
    vec3 tape=mix(mix(vec3(.104,.873,1.),vec3(.051,1.,.59),band),vec3(.877,1.,.256),crest);
    float top=1.-smoothstep(.009,.022,abs(height-.977));
    float blade=mix(.061,.731,crest)*lines(phase*.25,.045);
    float frame=max(.45*end,top);
    if(kind==2.||kind==4.)frame=max(frame,skylight*.62);
    if(kind<1.)frame=max(frame,fin*.46);
    vec3 outline=tape*(frame+.26*glint+.107*trim+blade);
    vec3 lobby=vec3(.996,.68,.311)*.49*(1.-strip)*smoothstep(3.,5.,h)*(1.-smoothstep(7.,8.,h));
    vec3 after=glazing+interior*(.71+.21*nearLod)+outline+lobby;
    pane=mix(pane,after,night);
  }
  return clamp(pane,0.,1.);
}
`
function towers(t: Course) {
  const g = silhouette(),
    mat = new T.MeshLambertMaterial()
  const calendarGrid = { value: district(t) },
    detailReflections = { value: 1 }
  mat.addEventListener('dispose', () => calendarGrid.value.dispose())
  const values = new Float32Array(365 * 4)
  g.setAttribute('parcelInfo', new T.InstancedBufferAttribute(values, 4))
  const boxes = new T.InstancedMesh(g, mat, 365)
  boxes.frustumCulled = false
  boxes.castShadow = boxes.receiveShadow = true
  const map = new Map(t.towers.map((b) => [b.d.id, b]))
  const days = [...t.cal.days.filter((d) => d.n > 0), ...t.cal.days.filter((d) => !d.n)]
  const vector = new T.Object3D()
  for (const [i, d] of days.entries()) {
    const b = map.get(d.id)
    boxes.setColorAt(i, new T.Color(palette[d.level]))
    values.set(
      [d.id * 5 + (b?.kind ?? 0), (b?.dx ?? 1) * 2, (b?.dz ?? 1) * 2, d.id === t.cal.peak ? 5 : d.level],
      i * 4,
    )
  }
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { calendarGrid, detailReflections })
    s.vertexShader =
      section +
      '\nvarying vec3 loc,wp,tint,normalW;varying vec4 parcel;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      transformed=profile(position);
      parcel=parcelInfo;loc=position;tint=instanceColor;
      wp=(instanceMatrix*vec4(transformed,1.)).xyz;
      normalW=normal;
    `,
      )
    s.fragmentShader =
      common +
      glass +
      s.fragmentShader.replace('#include <color_fragment>', '').replace(
        '#include <opaque_fragment>',
        `
        float sun=sat(length(reflectedLight.directDiffuse.rgb)*.95);
        vec3 col=facade(sun);
        outgoingLight=mix(tint,pow(col,vec3(2.2)),smoothstep(.01,.62,morph));
        #include <opaque_fragment>
      `,
      )
  }
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
  depth.onBeforeCompile = (s) => {
    s.uniforms.morph = uniforms.morph
    s.vertexShader =
      section +
      '\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed=profile(position);',
      )
  }
  boxes.customDepthMaterial = depth
  const attrs = [
    boxes.instanceMatrix,
    boxes.instanceColor!,
    g.getAttribute('parcelInfo') as T.InstancedBufferAttribute,
  ]
  const data = attrs.map((a) => a.array.slice())
  let prev = -1,
    first = -1,
    last = -1
  function bound(x: number, all: boolean, rear: boolean) {
    let a = 0,
      b = t.cal.active
    if (!all) {
      while (a < b && X(days[a].w) < x - (rear ? 857 : 225)) a++
      while (b > a && X(days[b - 1].w) > x + 1135) b--
    }
    if (a === first && b === last) return
    for (let i = 0; i < attrs.length; i++) {
      const attr = attrs[i]
      attr.array.set(data[i].subarray(a * attr.itemSize, b * attr.itemSize))
      attr.needsUpdate = true
    }
    boxes.count = b - a
    first = a
    last = b
  }
  function grow(f: number) {
    if (f === prev) return
    g.setDrawRange(0, f === 0 ? 60 : Infinity)
    if (prev === 1) {
      for (let i = 1; i < attrs.length; i++) {
        attrs[i].array.set(data[i])
        attrs[i].needsUpdate = true
      }
      first = last = -1
    }
    const initial = BLOCK * 0.839
    for (const [i, d] of days.entries()) {
      const b = map.get(d.id)
      const k = smooth((0.24 * d.w) / 52, 0.76 + (0.24 * d.w) / 52, f)
      const h = b ? mix(0.12, b.h, k) : 0.12,
        y = b ? h / 2 : 0.06 - 4 * k
      vector.position.set(mix(X(d.w), b?.x ?? X(d.w), k), y, mix(Z(d.r), b?.z ?? Z(d.r), k))
      vector.scale.set(mix(initial, b ? 2 * b.dx : initial, k), h, mix(initial, b ? 2 * b.dz : initial, k))
      // A submerged empty parcel must also disappear in the mirrored view.
      if (!b && k > 0.06) vector.scale.setScalar(0.00001)
      vector.updateMatrix()
      boxes.setMatrixAt(i, vector.matrix)
    }
    if (f === 1) data[0].set(boxes.instanceMatrix.array)
    boxes.count = f > 0.53 ? t.cal.active : 365
    boxes.instanceMatrix.needsUpdate = true
    prev = f
  }
  grow(0)
  return { boxes, grow, bound, detailReflections, calendarGrid }
}
export function city(t: Course) {
  const { boxes, grow, bound, detailReflections, calendarGrid } = towers(t)
  const scene = new T.Group(),
    details = new T.Group()
  const seals = new MeshBuilder(),
    bright = new MeshBuilder(),
    vents = new MeshBuilder()
  const roofs = rooftops()
  for (const tower of t.towers) {
    const { x, z, h, dx, dz, d, kind } = tower
    const w = dx * 2,
      b = dz * 2,
      peak = t.cal.peak === d.id
    seals.material(0x114339).box({ x, y: 1.29, z }, w + 2, 3, b + 2)
    seals.material(0xe9e2bf).box({ x, y: 2.73, z }, w + 2.86, 0.53, b + 2.86)
    const inset = kind === 1 ? 0.804 : kind === 2 ? 0.828 : kind === 3 ? 0.92 : 1
    const roof = new T.Color(palette[d.level])
    seals.material(0x173d35).box({ x, y: h + 0.53, z }, w * 0.77 * inset, 1, b * 0.77 * inset)
    seals.material(roof).box({ x, y: h + 1.19, z }, w * 0.751 * inset, 0.37, b * 0.751 * inset)
    const cap = peak ? 21 : kind === 1 ? 7 : kind === 3 ? 11 : 2.25
    roofs.add(tower, cap)
    seals.material(0x32685b).box({ x, y: h + 1 + cap * 0.5, z }, w * 0.48, cap, b * 0.48)
    seals
      .material(peak ? 0xd7ff50 : roof.clone().multiplyScalar(1.29))
      .box({ x, y: h + 1.1 + cap, z }, w * 0.51, 0.41, b * 0.51)
    if (peak || kind === 2 || kind === 4) {
      const y = h + 1.1 + cap,
        top = peak ? 38 : 11
      seals.material(0x0a382f).beam({ x, y, z }, { x, y: y + top, z }, peak ? 1.7 : 0.48, 8, 0.08)
      bright.material(peak ? 0xe0ff47 : 0xff5530).box({ x, y: y + top, z }, 1, 2, 1)
    }
    if (peak) {
      for (let j = -1; j <= 1; j += 2)
        for (let i = -1; i <= 1; i += 2) {
          const edge = { x: x + i * dx * 0.79, y: h - 2, z: z + j * dz * 0.79 }
          bright
            .material(0xe1ff35)
            .beam(edge, { x: x + i * dx * 0.27, y: h + 39, z: z + j * dz * 0.27 }, 1.35)
          bright.beam(
            { ...edge, y: h + 8 },
            { x: x + i * dx * 0.43, y: h + 26, z: z + j * dz * 0.43 },
            0.62,
          )
        }
    }
    // Service cores, cooling plant, terraces and corner mullions.
    for (let k = -1; k <= 1; k++)
      vents
        .material(0x779e84)
        .box(
          { x: x + k * w * 0.19, y: h + 2.1, z: z - b * 0.307 * inset },
          w * 0.119 * inset,
          1.5,
          b * 0.09 * inset,
        )
    if ((kind === 0 || kind === 4) && w > 19 && b > 19)
      for (const s of [-1, 1])
        for (const j of [-1, 1]) {
          vents
            .material(kind === 4 ? 0x9dff84 : 0x369568)
            .box({ x: x + s * dx * 0.968, y: h * 0.53, z: z + j * dz * 0.928 }, 0.67, h * 0.94, 0.91)
        }
    if (kind === 1 || kind === 3) {
      for (let k = 0; k < 4; k++) {
        const y = h * (0.19 + 0.22 * k)
        const n = +(k >= 2) + +(k === 3)
        const a = kind === 3 ? (k === 3 ? 0.92 : 1) : 1 - 0.096 * n
        const c = kind === 3 ? a : 1 - 0.143 * n
        vents.material(kind === 3 ? 0xb2dc9d : 0x225447).box({ x, y, z }, w * a + 1.19, 0.44, b * c + 1.19)
      }
    }
  }
  const bases = seals.mesh(),
    fins = vents.mesh(),
    signs = bright.mesh(new T.MeshBasicMaterial({ vertexColors: true }))
  const streets = promenade(t),
    plant = roofs.flush()
  const screens = facades(t)
  details.add(liftRoof(bases), liftRoof(fins), liftRoof(signs), streets.group, plant, screens)
  scene.add(boxes, details)
  function update(f: number, s = 0, high = true, overview = false, rear = false) {
    detailReflections.value = high ? 1 : 0
    grow(f)
    if (f === 1) bound(t.at(s).x, overview, rear)
    streets.update(s, high, overview)
    details.visible = f > 0.48
    plant.visible = overview
    screens.visible = f > 0.76
    streets.group.scale.y = smooth(0.52, 0.94, f)
  }
  return { scene, boxes, update, calendarGrid }
}
