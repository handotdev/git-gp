import * as T from 'three'
import { smooth } from './calendar.ts'
import { sunVector, uniforms as atmosphere } from './sea.ts'
import { offset, type Course } from './course.ts'
import type { Car } from './drive.ts'
import type { Ghost } from './car.ts'
import { obscurance, resolveContact } from './contactLight.ts'
import { reflectionPass, resolveWet } from './wet.ts'
// The painted shaders in this project express colours in display space.
// Decode those surfaces when drawing into a linear compositing target.
const linear = { value: 0 }
export function prepareOptics(root: T.Object3D) {
  root.traverse((o) => {
    const m = (o as T.Mesh).material
    if (!(m instanceof T.ShaderMaterial) || m.uniforms.linearPass) return
    m.uniforms = { ...m.uniforms, linearPass: linear }
    m.fragmentShader =
      m.fragmentShader.replace(/void\s+main\s*\(\s*\)/, 'void original()') +
      `
      uniform float linearPass;
      void main(){
        original();
        if(linearPass>.5){
          vec3 v=gl_FragColor.rgb;
          gl_FragColor.rgb=mix(pow(max((v+.055)/1.055,vec3(0.)),vec3(2.4)),v/12.92,lessThanEqual(v,vec3(.04045)));
        }
      }`
  })
}
const vertex = `varying vec2 p;
void main(){
  p=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`
function pass(fragment: string, uniforms: Record<string, T.IUniform>) {
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const mat = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    depthWrite: false,
    depthTest: false,
  })
  const tri = new T.Mesh(geom, mat)
  tri.frustumCulled = false
  return tri
}
const veil = `
varying vec2 p;
uniform vec2 pixel,solarScreen;
uniform float incidence;
uniform sampler2D frame,depth;
void main(){
  // Low-frequency light spill and a shallow radial integration of visible
  // sky, occluded by the actual silhouettes in the multisampled Z buffer.
  vec3 hot=vec3(0.);
  for(int j=0;j<4;j++){
    vec2 d=vec2(j<2?-1.:1.,mod(float(j),2.)<.5?-1.:1.);
    vec3 c=texture2D(frame,p+d*pixel*1.33).rgb;
    float strength=smoothstep(.62,1.,max(max(c.r,c.g),c.b));
    hot+=strength*c*.25;
  }
  float glow=0.;
  if(incidence>.001){
    vec2 q=solarScreen-p;
    float falloff=exp(-dot(q,q)*6.);
    float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
    for(int i=0;i<15;i++){
      vec2 uv=p+q*(float(i)+offset)*.043;
      float z=texture2D(depth,uv).x;
      glow+=step(.999998,z)*.06666;
    }
    glow*=falloff*incidence;
  }
  gl_FragColor=vec4(hot,glow);
}`
const print = `
varying vec2 p;
uniform vec2 pixel;
uniform float speed,mixLens,exposure,night;
uniform vec3 car,ghost;
uniform vec4 shutter;
uniform mat4 unproject;
uniform sampler2D depth,frame,lights;
${resolveContact}
${resolveWet}
float protect(vec3 pos,vec3 center){
  vec3 a=abs(pos-center);
  return 1.-smoothstep(2.55,3.21,length(a.xz)+max(a.y-.67,0.)*2.);
}
vec4 glow(vec2 uv){
  vec4 light=texture2D(lights,uv)*.196;
  for(int i=0;i<8;i++){
    float phi=float(i)*2.39996;
    vec2 d=vec2(cos(phi),sin(phi))*pixel*(6.+float(i)*1.54);
    light+=texture2D(lights,clamp(uv+d,0.,1.))*.1005;
  }
  return light;
}
void main(){
  vec3 c=texture2D(frame,p).rgb;
  float z=texture2D(depth,p).r;
  if(speed>0.){
    vec4 ndc=vec4(p*2.-1.,z*2.-1.,1.);
    vec4 wp=unproject*ndc;
    vec3 w=wp.xyz/wp.w;
    float protectCar=max(protect(w,car),protect(w,ghost));
    vec4 prev=ndc+shutter*wp.w;
    vec2 flow=(prev.xy/prev.w-ndc.xy)*.5;
    flow*=1.-protectCar;
    float len=length(flow);
    if(len>.00014){
      flow*=min(1.,.036/len);
      float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
      vec3 total=c*1.44;
      float sum=1.44;
      for(int i=0;i<9;i++){
        float f=(float(i)+seed)/9.-.5;
        vec2 uv=clamp(p+flow*f,0.,1.);
        float w=1.-abs(f)*.79;
        total+=texture2D(frame,uv).rgb*w;
        sum+=w;
      }
      c=total/sum;
    }
  }
  if(night>.01){
    float material=1.-smoothstep(.12,.64,texture2D(frame,p).a);
    if(material>0.)c+=glancing(p)*material*night;
  }
  c*=1.-mixLens*contactLight(z)*vec3(.86,.811,.759);
  vec4 gl=glow(p);
  vec3 sun=gl.a*vec3(.123,.088,.043);
  c+=mixLens*(gl.rgb*(.117+.222*night)+sun);
  vec2 edge=(p-.5)*1.7;
  float vignette=clamp(dot(edge,edge)-.1,0.,1.);
  vec3 graded=c*vec3(1.018,1.008,.968);
  graded=graded*(1.042-.159*vignette)+vec3(.0004,.0022,.0036);
  c=mix(c,graded,mixLens);
  c*=exposure;
  c=mix(pow(c,vec3(1./2.4))*1.055-.055,c*12.92,lessThanEqual(c,vec3(.0031308)));
  gl_FragColor=vec4(c,1.);
}`
export function lens() {
  const frame = new T.WebGLRenderTarget(2, 2, { samples: 4, stencilBuffer: false })
  frame.depthTexture = new T.DepthTexture(2, 2, T.UnsignedIntType)
  frame.depthTexture.minFilter = frame.depthTexture.magFilter = T.NearestFilter
  const glow = new T.WebGLRenderTarget(2, 2, { depthBuffer: false, stencilBuffer: false })
  const wet = new T.WebGLRenderTarget(2, 2, { depthBuffer: false, stencilBuffer: false })
  const shade = new T.WebGLRenderTarget(2, 2, {
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  const uniforms = {
    night: atmosphere.night,
    wet: { value: wet.texture },
    normalHint: { value: new T.Vector3() },
    shade: { value: shade.texture },
    halfPixel: { value: new T.Vector2() },
    lensInfo: { value: new T.Vector4() },
    frame: { value: frame.texture },
    depth: { value: frame.depthTexture },
    lights: { value: glow.texture },
    unproject: { value: new T.Matrix4() },
    pixel: { value: new T.Vector2() },
    speed: { value: 0 },
    mixLens: { value: 1 },
    shutter: { value: new T.Vector4() },
    exposure: { value: 1 },
    solarScreen: { value: new T.Vector2() },
    incidence: { value: 0 },
    car: { value: new T.Vector3() },
    ghost: { value: new T.Vector3() },
  }
  const raw = new T.Camera(),
    light = pass(veil, uniforms),
    compose = pass(print, uniforms),
    contact = pass(obscurance, uniforms)
  const reflection = pass(reflectionPass, uniforms)
  const sun = new T.Vector3(),
    view = new T.Vector3(),
    V = new T.Matrix4()
  function prepare(
    renderer: T.WebGLRenderer,
    camera: T.PerspectiveCamera,
    t: Course,
    c: Car,
    other: Ghost | undefined,
    fade: number,
    blur: number,
    active: boolean,
  ) {
    linear.value = active ? 1 : 0
    if (!active) return
    const w = renderer.domElement.width,
      h = renderer.domElement.height
    frame.setSize(w, h)
    glow.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
    shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    uniforms.halfPixel.value.set(1 / shade.width, 1 / shade.height)
    const proj = camera.projectionMatrix.elements
    uniforms.lensInfo.value.set(1 / proj[0], 1 / proj[5], camera.near, camera.near / camera.far - 1)
    uniforms.pixel.value.set(1 / w, 1 / h)
    camera.updateMatrixWorld()
    camera.getWorldDirection(view)
    sun.copy(camera.position).addScaledVector(sunVector, 2000).project(camera)
    uniforms.incidence.value =
      (1 - atmosphere.night.value) *
      smooth(0.629, 0.958, view.dot(sunVector)) *
      smooth(0.75, 0.11, Math.max(Math.abs(sun.x) - 1, Math.abs(sun.y) - 1))
    uniforms.solarScreen.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5)
    V.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    uniforms.unproject.value.copy(V).invert()
    const m = t.at(c.s)
    if (uniforms.night.value > 0.01) {
      wet.setSize(shade.width, shade.height)
      uniforms.normalHint.value
        .set(
          -m.grade * Math.cos(m.yaw) + m.bank * Math.sin(m.yaw),
          1,
          -m.grade * Math.sin(m.yaw) - m.bank * Math.cos(m.yaw),
        )
        .transformDirection(camera.matrixWorldInverse)
    }
    uniforms.car.value.copy(offset(m, c.u, 0.56))
    if (other) uniforms.ghost.value.copy(offset(t.at(other.s), other.u, 0.56))
    else uniforms.ghost.value.set(0, -50, 0)
    uniforms.mixLens.value = fade
    uniforms.speed.value = blur
    const shutter = (0.0048 + 0.0036 * smooth(0, 0.28, c.boost)) * blur
    const x = c.v * Math.cos(m.yaw) - c.side * Math.sin(m.yaw),
      z = c.v * Math.sin(m.yaw) + c.side * Math.cos(m.yaw)
    uniforms.shutter.value
      .set(x, c.v * m.grade, z, 0)
      .multiplyScalar(shutter)
      .applyMatrix4(V)
    return frame
  }
  function render(renderer: T.WebGLRenderer) {
    if (uniforms.night.value > 0.01) {
      renderer.setRenderTarget(wet)
      renderer.render(reflection, raw)
    }
    renderer.setRenderTarget(shade)
    renderer.render(contact, raw)
    renderer.setRenderTarget(glow)
    renderer.render(light, raw)
    renderer.setRenderTarget(null)
    renderer.render(compose, raw)
    linear.value = 0
  }
  return { prepare, render, frame, linear }
}
