import * as T from 'three'
import { redCar, blueCar, numberFor } from './livery.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { offset, type Course } from './course.ts'
import { clamp, smooth } from './calendar.ts'
import { bodyYaw, HZ, type Car } from './drive.ts'
import type { Touch } from './contact.ts'
import { traceDistrict } from './reflections.ts'
import { uniforms } from './sea.ts'

export type Ghost = {
  // A physical rival shares the model, never the recorded ghost material.
  seat?: 0 | 1
  accel?: number
  hit?: number
  slowYaw?: number
  bump?: number
  finish?: number
  yawOffset?: number
  chaseVisibility?: number
  s: number
  u: number
  side: number
  v: number
  slip: number
  turn: number
  dist: number
}
// Material parameters travel with each vertex. One body and four independently
// articulated wheel calls instead of one draw for every finish on every part.
function prepare(model: T.Object3D) {
  const parts: T.BufferGeometry[] = []
  for (const obj of model.children as T.Mesh[]) {
    if (!obj.isMesh) continue
    obj.updateMatrix()
    const g = obj.geometry.clone().applyMatrix4(obj.matrix)
    const m = obj.material as T.MeshStandardMaterial
    const n = g.attributes.position.count
    const tint = new Float32Array(n * 3),
      surface = new Float32Array(n * 3)
    const c = m.color.clone()
    if (m.name === 'Vermilion' || m.name === 'Flame') c.multiplyScalar(1.13)
    for (let j = 0; j < n; j++) {
      c.toArray(tint, 3 * j)
      surface[3 * j] = m.roughness
      surface[3 * j + 1] = m.metalness
      surface[3 * j + 2] =
        m.name === 'Rain' ? 2 : m.name === 'Lettering' ? 0.36 : m.name === 'Signal' ? 0.24 : 0
    }
    g.setAttribute('color', new T.BufferAttribute(tint, 3))
    g.setAttribute('surface', new T.BufferAttribute(surface, 3))
    parts.push(g)
  }
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return g
}
function contact() {
  const cn = document.createElement('canvas')
  cn.width = 256
  cn.height = 128
  const ctx = cn.getContext('2d')!
  function shade(x: number, z: number, w: number, h: number, opacity: number) {
    ctx.save()
    ctx.translate(128 - x * 33, 64 - z * 33)
    ctx.scale(w * 33, h * 33)
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(0, 'rgba(2,10,19,' + opacity + ')')
    g.addColorStop(0.52, 'rgba(2,10,19,' + opacity * 0.84 + ')')
    g.addColorStop(1, 'rgba(0,9,15,0)')
    ctx.fillStyle = g
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  shade(0.24, 0, 3.3, 1.24, 0.97)
  shade(0.68, 0, 2.58, 1.15, 0.94)
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      shade(1.615 * a, 0.91 * b, 0.715, 0.43, 0.94)
      shade(1.615 * a, 0.91 * b, 0.29, 0.32, 0.99)
    }
  const tex = new T.CanvasTexture(cn)
  tex.colorSpace = T.SRGBColorSpace
  const mat = new T.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  const m = new T.Mesh(new T.PlaneGeometry(7.76, 3.88), mat)
  m.rotation.x = -Math.PI / 2
  m.position.y = 0.035
  m.renderOrder = 1
  return m
}
function wingNumber(seat: 0 | 1) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 160
  const g = canvas.getContext('2d')!
  g.fillStyle = seat === 0 ? redCar : blueCar
  g.fillRect(0, 0, 256, 160)
  g.fillStyle = '#fffdf1'
  g.font = 'italic 900 150px Arial, sans-serif'
  g.textAlign = 'center'
  g.fillText(numberFor(seat), 122, 134)
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 4
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshBasicMaterial({ map, toneMapped: false })
}
export function createCars() {
  const vehicle = new T.Group(),
    ghost = new T.Group(),
    playerRig = new T.Group(),
    ghostRig = new T.Group()
  const solid = new T.Group()
  const shade = contact(),
    otherShade = shade.clone()
  const numbers = [wingNumber(0), wingNumber(1)]
  const plate = new T.Mesh(new T.PlaneGeometry(0.34, 0.213), numbers[0])
  plate.rotation.set(0, -Math.PI / 2, -0.189, 'ZYX')
  plate.position.set(-2.536, 1.041, 0.7)
  const second = plate.clone()
  vehicle.add(playerRig, shade)
  ghost.add(ghostRig, solid, otherShade)
  const lamp = { value: 1 },
    lit = { value: new Float32Array(5) }
  const calendarGrid = { value: null as T.DataTexture | null },
    shine = { value: 1 }
  const portal = { value: new T.Vector4() },
    plane = { value: new T.Vector4() }
  const floods = { value: new T.Vector4() }
  const mat = new T.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.3,
    side: T.DoubleSide,
    envMapIntensity: 0.54,
  })
  const rivalMat = mat.clone()
  const paint = { value: 0 },
    rivalPaint = { value: 0 },
    rivalLamp = { value: 1 }
  function finishPaint(material: T.MeshStandardMaterial, lamp: { value: number }, team: { value: number }) {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        lamp,
        team,
        lit,
        portal,
        plane,
        calendarGrid,
        shine,
        floods,
        night: uniforms.night,
      })
      s.vertexShader =
        'attribute vec3 surface;varying vec3 vSurf,body,paintPoint;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvSurf=surface;body=position;paintPoint=(modelMatrix*vec4(position,1.)).xyz;',
        )
      s.fragmentShader =
        `
      uniform float lamp,lit[5],shine,night,team;
      uniform vec4 floods;
      uniform vec4 portal,plane;
      varying vec3 vSurf,body,paintPoint;
      float sat(float n){return clamp(n,0.,1.);}
      float tooth(float x) {
        float p = fract(x*.1031);
        p *= p+33.33;
        return fract((p+p)*p);
      }
      float wear(float x){
        return mix(tooth(floor(x)),tooth(floor(x)+1.),smoothstep(0.,1.,fract(x)));
      }
      ${traceDistrict}
    ` +
        s.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `
        // Swap only the enamel. Keep carbon, rain light, lettering, rim
        // highlights, tyre texture and reflective clearcoat intact.
        if(team>1.5 && vSurf.z<1.){
          if(diffuseColor.r>.32&&diffuseColor.g<.22&&diffuseColor.b<.17)
            diffuseColor.rgb=vec3(.014,.118,1.24)*(.68+diffuseColor.r*.36);
          if(vSurf.z>.2&&vSurf.z<.3)diffuseColor.rgb=vec3(.18,1.,1.18);
        }
        float roughnessFactor=vSurf.x;
        // The slick tyres pick up directional rubber wear. Fade the fine
        // structure as each groove goes below the size of a screen pixel.
        float px=max(fwidth(body.z),.00001);
        if (vSurf.x>.61&&vSurf.x<.64){
          float band=body.z+.0007*sin(body.y*24.+body.x*13.);
          float dust=(wear(95.*band)-.5)*(1.-smoothstep(.006,.022,px));
          float grain=(wear(376.*band)-.5)*(1.-smoothstep(.0019,.006,px));
          float line=1.-smoothstep(.00041,.00175+px*.45,abs(body.z-.019));
          float pickup=dust*.27+grain*.35-.21*line*min(1.,.004/px);
          diffuseColor.rgb*=vec3(.818,.787,.753)+pickup;
          roughnessFactor+=-.06+pickup*.48;
        }
      `,
          )
          .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vSurf.y;')
          .replace(
            '#include <emissivemap_fragment>',
            `
        totalEmissiveRadiance=diffuseColor.rgb*(vSurf.z>1.0?lamp:vSurf.z);
        float bright=step(.6,diffuseColor.r)*step(diffuseColor.g,.19);
        totalEmissiveRadiance+=bright*diffuseColor.rgb*vec3(.24,.065,.04);
        if(team>1.5&&diffuseColor.b>.6&&diffuseColor.r<.19)
          totalEmissiveRadiance+=diffuseColor.rgb*vec3(.05,.13,.36);
        if(lit[0]>0.0&&vSurf.x<.46){
          vec3 V=normalize(vViewPosition);
          vec3 rf=reflect(-V,normal);
          float glint=0.,foil=0.;
          for(int i=0;i<5;i++){
            float r=length(rf.xy-vec2(.23*(float(i)-2.),.58));
            float lens=lit[i];
            glint+=lens*(.2*exp(-7.*r)+2.36*exp(-26.*r));
            float stripe=length(vec2(body.z-(float(i)-2.)*.301,(body.x+2.32)*.55));
            foil+=lens*(1.-smoothstep(.016,.112,stripe))*smoothstep(1.13,1.16,body.y);
          }
          totalEmissiveRadiance+=vec3(1.,.028,.009)*glint+vec3(1.83,.48,.31)*foil;
        }
      `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
        if(shine>.1&&vSurf.x<.42&&vSurf.z<.2){
          vec3 viewDir=normalize(vViewPosition);
          vec3 ray=(vec4(reflect(-viewDir,normal),0.)*viewMatrix).xyz;
          float grazing=pow(1.-sat(dot(viewDir,normal)),3.);
          float sky=smoothstep(-.09,.05,ray.y);
          vec3 farLight=mix(vec3(.115,.173,.184),mix(vec3(.97,.923,.773),vec3(.44,.735,.91),sat(ray.y)),sky);
          vec3 environment=adjacent(paintPoint,ray,farLight,true);
          environment=mix(environment,environment*vec3(.32,.611,.827),night);
          float coat=(1.-smoothstep(.2,.44,vSurf.x))*(.06+.31*grazing);
          if(vSurf.x<.12)coat=.65;
          outgoingLight=outgoingLight*(1.-coat*.41)+environment*environment*coat;
          // Tangent-plane approximation for reflections in the streak arcade.
          // Its pitch is sampled from consecutive days, including on curves.
          if(portal.w>.01&&ray.y>.06){
            vec2 q=paintPoint.xz-portal.xz+ray.xz*(portal.y-paintPoint.y)/ray.y;
            float station=dot(q,plane.xy);
            float transverse=abs(dot(q,vec2(-plane.y,plane.x)));
            float line=abs(fract(station/plane.z+.5)-.5)*plane.z;
            float strength=(1.-smoothstep(.11,.61,line))*(1.-smoothstep(6.,9.,transverse));
            strength*=smoothstep(.05,.28,ray.y)*(1.-smoothstep(13.,26.,abs(station)));
            outgoingLight+=vec3(.214,.668,.061)*strength*portal.w;
          }
        }
        if(night>0.){
          vec3 v=normalize(vViewPosition);
          float l=sat(dot(normal,vec3(-.57,.79,.23)));
          float r=sat(dot(normal,vec3(.57,.79,.23)));
          float top=sat(dot(normal,vec3(.0,.909,.41)));
          vec3 white=vec3(1.,.857,.677)*(l*floods.x+r*floods.y);
          vec3 led=vec3(.77,1.,.355)*floods.z+vec3(.677,.952,1.)*floods.w;
          vec3 wash=white+led*top;
          vec3 gloss=reflect(-v,normal);
          float edge=pow(1.-abs(dot(v,normal)),3.);
          float strip=1.-smoothstep(.026,.23,abs(gloss.y-.72));
          float glint=pow(sat(dot(gloss,vec3(-.669,.722,.17))),48.)*floods.x
                     +pow(sat(dot(gloss,vec3(.669,.722,.17))),48.)*floods.y;
          vec3 pearlescent=diffuseColor.rgb*(vec3(.277,.246,.24)+wash*.529)
                           +vec3(.75,.927,1.)*(edge*.12+strip*.061+glint*.72)
                           +led*strip*.17;
          outgoingLight+=night*pearlescent;
        }
        #include <opaque_fragment>
      `,
          )
    }
  }
  finishPaint(mat, lamp, paint)
  finishPaint(rivalMat, rivalLamp, rivalPaint)
  const ghostMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: { alpha: { value: 0.58 } },
    vertexShader: `varying vec3 N,V;varying vec3 tint;
      attribute vec3 color;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);N=normalMatrix*normal;V=-v.xyz;tint=color;gl_Position=projectionMatrix*v;}`,
    fragmentShader: `varying vec3 N,V; varying vec3 tint;uniform float alpha;
      void main(){vec3 n=normalize(N);float f=1.-abs(dot(n,normalize(V)));float line=pow(f,2.);
      vec3 c=mix(vec3(.03,.31,.88),vec3(.66,1.,1.),.25+line*.8+n.y*.24+tint.r*.3);
      float fade=smoothstep(.77,3.5,length(V));
      if(fade*alpha<.005)discard;
      c+=.09*sin(gl_FragCoord.y*1.6);gl_FragColor=vec4(c,clamp(alpha*fade*(.72+line*.73),0.,1.));}`,
  })
  const ready = new GLTFLoader().loadAsync('/mare.glb').then((glb) => {
    for (const name of ['Coach', 'FrontL', 'FrontR', 'RearL', 'RearR']) {
      const part = glb.scene.getObjectByName(name)!
      const geo = prepare(part)
      const p = new T.Mesh(geo, mat),
        q = new T.Mesh(geo, ghostMat)
      p.position.copy(part.position)
      q.position.copy(part.position)
      p.name = q.name = name
      p.castShadow = true
      p.receiveShadow = true
      q.renderOrder = 3
      const live = p.clone()
      live.material = rivalMat
      if (name === 'Coach') {
        p.add(plate)
        live.add(second)
      }
      playerRig.add(p)
      ghostRig.add(q)
      solid.add(live)
    }
  })
  const place = (
    track: Course,
    c: Ghost,
    obj: T.Group,
    rig: T.Group,
    accel: number,
    suspension?: { roll: number; pitch: number },
  ) => {
    const p = track.at(c.s)
    obj.position.copy(offset(p, c.u))
    obj.rotation.set(-Math.atan(p.bank), -p.yaw, Math.atan(p.grade), 'YZX')
    rig.rotation.y = -bodyYaw(c)
    const bounce = 0.009 * Math.sin(c.dist * 0.72) * clamp(Math.abs(c.v) / 60)
    const steer = c.turn
    for (const part of rig.children) {
      if (!part.name) continue
      if (part.name === 'Coach') {
        part.rotation.z = clamp(accel * 0.00076, -0.014, 0.012) + (suspension?.pitch ?? 0)
        part.rotation.x = steer * -0.022 + (suspension?.roll ?? 0)
        part.position.y = bounce
        if (suspension) {
          // Limit compression at the low corners of the wing. Wheels
          // and the contact shadow stay planted on the road.
          const dip = Math.abs(part.rotation.z) * 2.65 + Math.abs(part.rotation.x) * 1.13
          part.position.y = Math.max(bounce, dip - 0.055)
        }
      } else {
        part.rotation.order = 'YXZ'
        part.rotation.z = -c.dist / 0.398
        if (part.name.startsWith('Front')) part.rotation.y = -steer * 0.15 + c.slip * 0.245
      }
    }
  }
  function drive(
    track: Course,
    c: Car,
    other: Ghost | undefined,
    lights: Float32Array,
    high: boolean,
    steady: boolean,
    touch?: Touch | null,
  ) {
    const physical = other?.seat !== undefined
    const seat = other?.seat === 0 ? 1 : 0
    paint.value = physical ? seat + 1 : 0
    rivalPaint.value = 2 - seat
    plate.visible = physical
    plate.material = numbers[seat]
    second.material = numbers[1 - seat]
    ghostRig.visible = !physical
    solid.visible = otherShade.visible = physical
    // Load both suspensions from the same physical tick. Steering and
    // wheel travel stay independent. Never re-start this motion on ACK.
    let pitch = 0,
      roll = 0
    if (physical && !steady && touch && c.ticks >= touch.tick && c.ticks - touch.tick < 33) {
      const age = (c.ticks - touch.tick) / HZ
      const force = Math.sin(age * 43) * Math.exp(-age * 15) * clamp(touch.strength / 4.3)
      roll = force * touch.side * (seat ? -0.054 : 0.054)
      pitch = force * clamp(c.s - other.s, -1, 1) * (1 - Math.abs(touch.side)) * 0.014
    }
    place(track, c, vehicle, playerRig, c.accel, physical ? { roll, pitch } : undefined)
    shine.value = high ? 1 : 0
    portal.value.w = 0
    const streak = track.cal.streak
    if (high && !steady && streak?.length >= 3) {
      const index = track.dayAt(c.s).id,
        day = index - streak.start
      if (day >= 0 && day < streak.length) {
        const station = track.dayS(index),
          at = track.at(station)
        const pitch = Math.max(10, track.dayS(index + 1) - station)
        const height = 9.31 + 1.25 * Math.sin((day / (streak.length - 1)) * Math.PI)
        const fade = smooth(-0.5, 1.5, day) * smooth(streak.length - 0.5, streak.length - 2.5, day)
        portal.value.set(at.x, at.y + height, at.z, fade)
        plane.value.set(Math.cos(at.yaw), Math.sin(at.yaw), pitch, 1)
      }
    }
    lamp.value = Math.abs(c.v) < 1 || Math.sign(c.v) * c.accel < -5 || c.hit > 0 ? 4.5 : 0.75
    lit.value.set(lights)
    ghost.visible = !!other && Math.abs(other.s - c.s) < 260
    if (other && ghost.visible) {
      if (physical) {
        place(track, other, ghost, solid, other.accel ?? 0, { roll: -roll, pitch: -pitch })
        rivalLamp.value =
          Math.abs(other.v) < 1 || Math.sign(other.v) * (other.accel ?? 0) < -5 || other.hit ? 4.5 : 0.75
        ghost.visible = vehicle.visible
        return
      }
      place(track, other, ghost, ghostRig, 0)
      const side = Math.abs(other.u - c.u),
        front = other.s - c.s
      const overlap = smooth(1.65, -0.32, front) * smooth(2.33, 0.6, side)
      ghostMat.uniforms.alpha.value =
        (other.chaseVisibility ?? 1) *
        0.78 *
        smooth(0, 2.75, Math.hypot(front, side) * 1.4) *
        (1 - 0.61 * overlap)
      ghost.visible = ghostMat.uniforms.alpha.value > 0.004
    }
  }
  return {
    vehicle,
    ghost,
    ghostOpacity: ghostMat.uniforms.alpha,
    solid,
    drive,
    ready,
    playerRig,
    calendarGrid,
    floods,
  }
}
