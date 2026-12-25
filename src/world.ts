import type { Touch } from './contact.ts'
import type { Strike } from './prediction.ts'
import { visibility } from './visibility.ts'
import { architecture } from './architecture.ts'
import { coast } from './coast.ts'
import { effects, type Trace } from './effects.ts'
import { lens, prepareOptics } from './lens.ts'
import { ocean, lighting, fogColor, uniforms, sunVector } from './sea.ts'
import { createCars, type Ghost } from './car.ts'
import { direct, finishWidth, paperWidth } from './director.ts'
import * as T from 'three'
import { city } from './city.ts'
import { road } from './road.ts'
import { type Course } from './course.ts'
import { mix, smooth } from './calendar.ts'
import { startLights } from './grid.ts'
import type { Car } from './drive.ts'
const skyColor = new T.Color(0xaddde9),
  horizon = new T.Color('#343f67'),
  moon = new T.Color(0xcad8ff),
  sunset = new T.Color(0xfff1cf)
const skylight = new T.Color(0x829fef),
  reflected = new T.Color(0x716b90)
export class World {
  // Use the homepage background for the grid and its transition into the city.
  readonly sheet = getComputedStyle(document.documentElement).getPropertyValue('--sheet').trim()
  private readonly gridColor = new T.Color(this.sheet)
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(54, 1, 0.15, 13000)
  sun = new T.DirectionalLight(0xfff1cf, 2.5)
  light = new T.HemisphereLight(0xeaffff, 0xffdfaf, 1.8)
  road = new T.Group()
  furniture!: T.Group
  circuit!: ReturnType<typeof architecture>
  coast!: ReturnType<typeof coast>
  cars = createCars()
  readonly signal = new Float32Array(5)
  fx = effects(this.cars.playerRig)
  ocean = ocean(this.gridColor)
  lens = lens()
  optics = true
  rearView = false
  strike?: Strike
  traffic?: { car: Car; trace: Trace; touch?: Touch | null }
  otherFX?: ReturnType<typeof effects>
  night = false
  private flushInstances = false
  track!: Course
  city!: ReturnType<typeof city>
  visible!: ReturnType<typeof visibility>
  W = 1
  H = 1
  high = true
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    const r = this.renderer
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFShadowMap
    const s = this.sun
    s.castShadow = true
    s.shadow.mapSize.set(2048, 2048)
    Object.assign(s.shadow.camera, { left: -165, right: 165, bottom: -165, top: 165, near: 5, far: 740 })
    s.shadow.normalBias = 0.077
    s.shadow.bias = -0.00014
    this.scene.background = this.gridColor.clone()
    this.scene.fog = new T.FogExp2(fogColor, 0.00188)
    this.scene.environment = lighting()
    this.scene.add(this.fx.group)
    this.scene.add(
      this.cars.vehicle,
      this.cars.ghost,
      this.sun,
      s.target,
      this.light,
      this.ocean.sky,
      this.ocean.sea,
    )
  }
  resize(w: number, h: number, dpr = 1) {
    this.W = w
    this.H = h
    this.renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false)
    this.camera.aspect = w / h
  }
  load(t: Course) {
    if (t === this.track) return
    if (this.track) {
      this.scene.remove(this.city.scene, this.road, this.coast.group)
      this.city.boxes.customDepthMaterial?.dispose()
      for (const node of [this.city.scene, this.road, this.coast.group])
        node.traverse((obj) => {
          if (obj instanceof T.InstancedMesh) obj.dispose()
          if (obj instanceof T.Mesh || obj instanceof T.Points) {
            obj.geometry.dispose()
            obj.material.map?.dispose()
            obj.material.dispose()
          }
        })
    }
    this.track = t
    this.city = city(t)
    this.ocean.load(t)
    this.cars.calendarGrid.value = this.city.calendarGrid.value
    this.circuit = architecture(t)
    this.coast = coast(t)
    this.road = road(t, this.circuit.lights)
    this.furniture = this.road.getObjectByName('furniture') as T.Group
    this.road.add(this.circuit.group)
    this.scene.add(this.city.scene, this.road, this.coast.group)
    prepareOptics(this.scene)
    this.visible = visibility([this.road, this.city.scene, this.coast.group])
  }
  compact = false
  gridSize() {
    return this.compact ? finishWidth(this.W, this.H) : paperWidth(this.W, this.H)
  }
  stage(
    c: Car,
    intro = 8,
    outro = 0,
    reduced = false,
    ghost?: Ghost,
    trace?: Trace,
    ambient?: number,
    compact = false,
  ) {
    this.compact = compact
    const camera = this.camera,
      t = this.track
    const k = 1 - smooth(0, 3.3, outro),
      f = smooth(1.48, 3.97, intro) * k
    const overview = intro < 4.64 || outro > 0.74
    // Extend both batches before the shared shadow pass so the mirror
    // has the skyline behind us at the end of a long straight.
    this.city.update(f, c.s, this.high, overview, this.rearView)
    this.visible(t.at(c.s).x, this.high, overview, this.rearView)
    this.coast.update(f, c.s, this.renderer.domElement.height, reduced, this.high)
    const night = this.night ? smooth(0.06, 0.61, f) : 0
    uniforms.night.value = night
    uniforms.morph.value = f
    // During a variable red-light hold the director is stationary. Keep
    // the water and birds moving and meet the replay clock at lights out.
    uniforms.clock.value = ambient ?? Math.max(0, intro) + c.ticks / 120 + outro
    uniforms.haze.value = smooth(3.17, 5.04, intro) * smooth(1.81, 0, outro)
    const fog = this.scene.fog as T.FogExp2
    fog.density = mix(0.001745, 0.001238, night) * uniforms.haze.value + 0.00015 * f
    fog.color.copy(fogColor).lerp(horizon, night)
    ;(this.scene.background as T.Color).lerpColors(this.gridColor, skyColor, f)
    this.light.intensity = mix(0, mix(1.5, 1.08, night), f)
    this.sun.intensity = mix(Math.PI, mix(2.7, 0.83, night), f)
    this.light.color.setHex(0xeaffff).lerp(skylight, night)
    this.light.groundColor.setHex(0xffdfaf).lerp(reflected, night)
    this.scene.environmentIntensity = mix(1, 0.26, night)
    this.sun.color.copy(sunset).lerp(moon, night)
    const map = this.renderer.shadowMap
    // A shadow pass can cache the previous instance buffer for the next
    // renderer frame. On a jump straight to the static calendar there is
    // no following animation frame to upload its 365 restored transforms.
    this.flushInstances = map.enabled && f <= 0.22
    map.enabled = f > 0.22
    map.autoUpdate = false
    map.needsUpdate = map.enabled
    const size = this.high ? 2048 : 1024
    const shadow = this.sun.shadow
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size)
      shadow.map?.dispose()
      shadow.map = null
    }
    this.road.visible = f > 0.1
    this.road.scale.y = smooth(0.13, 0.74, f)
    this.furniture.visible = f > 0.468
    this.circuit.group.visible = f > 0.475
    this.circuit.lights.group.visible = night > 0.3
    this.circuit.group.scale.y = smooth(0.44, 0.847, f)
    startLights(intro, this.signal)
    this.circuit.setLights(this.signal)
    this.cars.vehicle.visible = f > 0.36
    const p = t.at(c.s)
    const light = this.circuit.lights
    this.cars.floods.value.set(
      light.sample(c.s, 0),
      light.sample(c.s, 1),
      light.sample(c.s, 2),
      light.sample(c.s, 3),
    )
    this.cars.drive(t, c, ghost, this.signal, this.high, reduced, this.traffic?.touch)
    this.fx.update(t, c, this.renderer.domElement.height, f > 0.8 && !reduced, trace, this.strike)
    // Sharing the material isn't enough. Braking, drift and boost must
    // be visible on the car you are trying to catch. Allocate these once,
    // only for a live pair. A recorded ghost cannot lay down tyre marks.
    const partner = this.traffic
    if (partner && !this.otherFX) {
      this.otherFX = effects(this.cars.solid, 0.64)
      this.scene.add(this.otherFX.group)
    }
    if (this.otherFX) {
      const on =
        f > 0.8 &&
        !reduced &&
        !!partner &&
        ghost?.seat !== undefined &&
        !partner.car.finish &&
        Math.abs(c.s - partner.car.s) < 100
      this.otherFX.update(t, partner?.car ?? c, this.renderer.domElement.height, on, partner?.trace)
    }
    direct(
      camera,
      c,
      t,
      this.W,
      this.H,
      intro,
      outro,
      reduced,
      compact,
      ghost?.seat !== undefined ? ghost : undefined,
      this.circuit.lowSigns,
    )
    const span = smooth(55, 1560, camera.position.y)
    const radius = 165 + span * 2360
    const focus = this.sun.target.position
    focus.set(mix(p.x + 74, 0, span), 0, p.z * (1 - span))
    this.sun.position.copy(focus).addScaledVector(sunVector, 360 + span * 2580)
    const sunCam = shadow.camera
    if (sunCam.right !== radius) {
      sunCam.top = sunCam.right = radius
      sunCam.bottom = sunCam.left = -radius
      sunCam.far = 740 + span * 5200
      sunCam.updateProjectionMatrix()
      shadow.normalBias = 0.077 + span * 0.72
    }
  }
  frame(
    c: Car,
    intro = 8,
    outro = 0,
    reduced = false,
    ghost?: Ghost,
    trace?: Trace,
    ambient?: number,
    compact = false,
  ) {
    this.stage(c, intro, outro, reduced, ghost, trace, ambient, compact)
    this.expose(c, ghost, reduced ? 0 : smooth(14, 55, c.v) * smooth(0.44, 0, outro))
  }
  expose(c: Car, ghost?: Ghost, blur = 0) {
    const f = uniforms.morph.value
    const { renderer, scene, camera, track } = this
    if (this.strike && blur > 0) {
      const { age, power, pan } = this.strike
      const kick = power * Math.exp(-age * 16) * Math.sin(55 * age)
      camera.rotateZ(pan * kick * 0.029)
      camera.rotateX(kick * (0.019 - 0.009 * Math.abs(pan)))
    }
    const target = this.lens.prepare(
      renderer,
      camera,
      track,
      c,
      ghost,
      smooth(0.44, 0.88, f),
      blur,
      this.optics && this.high && f > 0.4,
    )
    // Keep alpha opaque on the direct canvas. The reflection mask is
    // only meaningful in the intermediate linear colour attachment.
    uniforms.wetMask.value = target && uniforms.night.value > 0.01 ? 1 : 0
    this.ocean.draw(renderer, scene, camera, this.high, target)
    uniforms.wetMask.value = 0
    if (this.flushInstances) {
      renderer.render(scene, camera)
      this.flushInstances = false
    }
    if (target) this.lens.render(renderer)
  }
}
