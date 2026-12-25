import type { Strike } from './prediction.ts'
import * as T from 'three'
import { clamp, rnd, smooth } from './calendar.ts'
import { offset, type Course } from './course.ts'
import { bodyYaw, type Car } from './drive.ts'
import { uniforms } from './sea.ts'
export type Trace = (tick: number) => Car | undefined
const drops = 240,
  steps = 36
function stream(count: number, size: number) {
  const b = new T.BufferAttribute(new Float32Array(count * size), size)
  b.setUsage(T.DynamicDrawUsage)
  return b
}
// Animation samples the previous wheel poses at physics ticks. Nothing is
// integrated at render time, even in slow motion or when scrubbing a replay.
function residue(intensity: number) {
  const group = new T.Group()
  const cloud = new T.BufferGeometry(),
    pos = stream(drops, 3),
    params = stream(drops, 3)
  cloud.setAttribute('position', pos)
  cloud.setAttribute('shape', params)
  const pointMat = new T.ShaderMaterial({
    uniforms: { ...uniforms, height: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec3 shape;
      varying vec2 state;
      uniform float height;
      void main(){
        vec4 p=viewMatrix*vec4(position,1.);
        state=shape.yz;
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(height*shape.x/max(.1,-p.z),.5,360.);
      }`,
    fragmentShader: `
      uniform float clock;
      uniform sampler2D noiseMap;
      varying vec2 state;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=length(p)*2.;
        if(d>1.)discard;
        float k=state.y;
        if(k>=2.){
          float a=1.-smoothstep(.12,.98,d);
          gl_FragColor=vec4(mix(vec3(1.,.397,.044),vec3(1.,1.,.81),a),a*state.x);
        }else{
          float turbul=texture2D(noiseMap,.39*p+k+vec2(clock*.117,.027*clock)).b;
          float a=1.-smoothstep(.09,.98,d+.66*(turbul-.5));
          gl_FragColor=vec4(mix(vec3(.59,.703,.722),vec3(.99,.967,.89),turbul),a*state.x);
        }
      }`,
  })
  const smoke = new T.Points(cloud, pointMat)
  smoke.frustumCulled = false
  smoke.renderOrder = 4
  const marks = new T.BufferGeometry(),
    spots = stream(steps * 4, 3),
    paint = stream(steps * 4, 2)
  marks.setAttribute('position', spots)
  marks.setAttribute('uv', paint)
  const index: number[] = []
  for (let j = 0; j < 2; j++)
    for (let i = 1; i < steps; i++) {
      const b = 2 * steps * j + 2 * i
      index.push(b - 2, b - 1, b, b, b - 1, b + 1)
    }
  marks.setIndex(index)
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
    varying vec2 vUv;
    void main(){vUv=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: `
    varying vec2 vUv;
    void main(){
      float d=1.-smoothstep(.22,.5,abs(vUv.x-.5));
      gl_FragColor=vec4(.03,.052,.049,d*vUv.y);
    }`,
  })
  const rubber = new T.Mesh(marks, mat)
  rubber.frustumCulled = false
  rubber.renderOrder = 1
  group.add(smoke, rubber)
  const random = Array.from({ length: drops * 6 }, (_, i) => rnd(i * 139 + 8917))
  function update(t: Course, c: Car, h: number, trace?: Trace, strike?: Strike) {
    pointMat.uniforms.height.value = h
    let written = 0,
      skid = false
    for (let i = 0; i < steps; i++) {
      const ago = 2 * i
      const prev = trace?.(Math.max(0, c.ticks - ago))
      const car = prev && prev.resets === c.resets ? prev : c
      const start = smooth(1, 4, car.v) * smooth(19, 5, car.v) * smooth(1.1, 5, car.accel)
      const drift = smooth(0.13, 0.85, Math.abs(car.slip))
      const braking = smooth(-4, -15, car.accel)
      const power = Math.max(0.83 * start, drift, braking * 0.72, car.hit ? 0.75 * car.impact : 0)
      const tireYaw = bodyYaw(car)
      const cos = Math.cos(tireYaw),
        sin = Math.sin(tireYaw)
      const age = ago / 120
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1
        const x = -1.65 * cos - 0.913 * side * sin,
          u = car.u - 1.65 * sin + 0.913 * side * cos
        const p = t.at(car.s + x)
        const alpha = power * 0.83 * (1 - smooth(0.24, 0.59, age))
        if (power > 0.015) skid = true
        for (let k = 0; k < 2; k++) {
          const q = offset(p, u + (k - 0.5) * 0.43, 0.031)
          const id = 2 * (j * steps + i) + k
          spots.setXYZ(id, q.x, q.y, q.z)
          paint.setXY(id, k, alpha)
        }
        if (alpha > 0.014 && car.v > 1 && written < drops) {
          for (let z = 0; z < 2; z++) {
            const ri = ((Math.max(0, Math.floor(car.ticks * 0.5)) * 13 + z * 31 + 131 * j) % drops) * 6
            const width = 0.233 + age * (2.65 + random[ri] * 3.57)
            const posSide = u + (random[ri + 1] - 0.5) * width + age * side * 1.86
            const cp = offset(
              p,
              posSide,
              0.149 + age * (0.38 + 3.49 * random[ri + 2]),
              -0.29 + age * (random[ri + 3] - 0.41) * 2.4,
            )
            pos.setXYZ(written, cp.x, cp.y, cp.z)
            params.setXYZ(
              written,
              width,
              intensity * alpha * (0.166 + 0.24 * random[ri + 4]),
              random[ri + 5],
            )
            written++
          }
        }
      }
      if (car.hit > 0.434 && car.impact > 0.06 && Math.abs(car.u) > 5.4) {
        const side = Math.sign(car.u)
        for (let j = 0; j < 5 * car.impact && written < drops; j++) {
          const ri = ((j * 13 + i * 73) % drops) * 6
          const a = age + random[ri] * 0.038,
            hot = smooth(0.46, 0.021, a)
          const cp = offset(
            t.at(car.s + car.contact),
            side * (8.68 - a * (1 + random[ri + 1] * 8)),
            0.146 + a * (2 + random[ri + 2] * 9) - 9.81 * a * a * 0.5,
            a * random[ri + 3] * 17,
          )
          pos.setXYZ(written, cp.x, cp.y, cp.z)
          params.setXYZ(written, 0.018 + random[ri + 4] * 0.094 * car.impact, hot, 2)
          written++
        }
      }
    }
    if (strike && strike.power > 0.34 && strike.age < 0.31) {
      // The point of contact is usually behind a wheel or a wing from both
      // chase cameras. Let a few particles clear the tyre and trail in the
      // slipstream. Keep the depth test so they never draw through a car.
      for (let j = 0; j < 19 * strike.power && written < drops; j++) {
        const k = j * 6
        const age = strike.age + random[k] * 0.014
        const hot = smooth(0.17 + random[k + 1] * 0.14, 0.068, age)
        const cp = offset(
          t.at(strike.s + age * (strike.speed * (0.54 + random[k + 2] * 0.45) - random[k + 3] * 4.1)),
          strike.u + age * (random[k + 4] - 0.5) * 7.85,
          0.41 + age * (1.7 + random[k + 5] * 7.5) - 6.2 * age * age,
        )
        pos.setXYZ(written, cp.x, cp.y, cp.z)
        params.setXYZ(written++, 0.059 + random[k + 1] * 0.057, hot, 2)
      }
    }
    cloud.setDrawRange(0, written)
    rubber.visible = skid
    smoke.visible = written > 0
    if (written) {
      pos.needsUpdate = true
      params.needsUpdate = true
    }
    if (skid) {
      spots.needsUpdate = true
      paint.needsUpdate = true
    }
  }
  return { group, update, pointHeight: pointMat.uniforms.height }
}
function exhaust() {
  // Narrow, tapered wake of superheated exhaust. Edge strips flash in
  // the same chartreuse as the filled charge meter and the diffuser.
  const glow = { value: 0 },
    velocity = { value: 0 }
  const geo = new T.BufferGeometry()
  const verts: number[] = [],
    tex: number[] = [],
    idx: number[] = []
  function ribbon(
    x0: number,
    y: number,
    z: number,
    length: number,
    w0: number,
    w1: number,
    mode: number,
    vertical = false,
  ) {
    const k = verts.length / 3
    for (let i = 0; i <= 12; i++) {
      const q = i / 12
      for (let j = -1; j <= 1; j += 2) {
        const w = j * (w0 * (1 - q) + q * w1)
        verts.push(x0 - length * q, y + (vertical ? w : 0), z + (vertical ? 0 : w))
        tex.push(q, j, mode)
      }
      if (i) {
        const a = k + i * 2
        idx.push(a - 2, a - 1, a, a, a - 1, a + 1)
      }
    }
  }
  ribbon(-2.418, 0.592, 0, 1.69, 0.089, 0.185, 1)
  ribbon(-2.418, 0.592, 0, 1.69, 0.085, 0.181, 1, true)
  ribbon(-2.055, 0.089, 0, 3.28, 0.831, 1.51, 2)
  for (const j of [-1, 1]) {
    ribbon(-2.32, 0.182, 0.65 * j, 2.96, 0.061, 0.014, 0)
    ribbon(-2.37, 0.226, 0.715 * j, 2.42, 0.031, 0.008, 0)
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  geo.setAttribute('params', new T.Float32BufferAttribute(tex, 3))
  geo.setIndex(idx)
  const mat = new T.ShaderMaterial({
    uniforms: { ...uniforms, glow, velocity },
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      attribute vec3 params;varying vec3 q;
      uniform float clock,velocity,glow;
      void main(){
        q=params;
        vec3 p=position;
        if(q.z==1.)p.x+=q.x*(.33*sin(clock*53.)+.41*(1.-glow));
        p.z+=velocity*q.x*q.x;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec3 q;uniform float clock,glow;
      void main(){
        float z=abs(q.y),k=q.x;
        float strength=1.-smoothstep(.09,.97,z);
        vec3 color=vec3(.69,1.,.237);
        float v=glow*(1.-k)*strength;
        if(q.z==1.){
          color=mix(vec3(.2,.719,1.),vec3(1.,.938,.51),smoothstep(0.,.56,k));
          v=glow*strength*(1.-smoothstep(.086,.99,k))*(.83+.185*sin(k*28.-clock*118.));
        }else if(q.z==2.)v*=.23;
        gl_FragColor=vec4(color,v);
      }`,
  })
  const mesh = new T.Mesh(geo, mat)
  mesh.renderOrder = 5
  function update(c: Car, enabled: boolean) {
    mesh.visible = c.boost > 0 && enabled
    glow.value = smooth(0, 0.233, c.boost) * smooth(1.624, 1.535, c.boost)
    velocity.value = clamp(-c.side * 0.087, -1, 1)
  }
  return { mesh, update }
}
export function effects(rig: T.Group, intensity = 1) {
  const traces = residue(intensity),
    boost = exhaust()
  rig.add(boost.mesh)
  function update(t: Course, c: Car, height: number, enabled: boolean, trace?: Trace, strike?: Strike) {
    traces.group.visible = enabled && !!trace && (c.v > 0 || !!strike)
    if (traces.group.visible) traces.update(t, c, height, trace, strike)
    boost.update(c, enabled)
  }
  return { group: traces.group, update, pointHeight: traces.pointHeight }
}
