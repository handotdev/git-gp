// Imported by the dev-only browser camera fixture. Compare occupied pixels
// of the real animated meshes with and without the other rig in its way.
// The game renders normally for the screenshots. No material changes.
import * as T from 'three'
import { start } from '../src/drive.ts'
import { viewfinder } from '../src/cameras.ts'
import { GO } from '../src/grid.ts'

export function inspectView(w) {
  const renderer = w.renderer
  const height = 400,
    width = Math.round(height * w.camera.aspect)
  const clone = new T.Scene()
  const models = [w.cars.playerRig, w.cars.solid].map((rig, i) => {
    const material = new T.MeshBasicMaterial({ color: i ? 0x0000ff : 0xff0000 })
    return rig.children
      .filter((p) => p.name && p.isMesh)
      .map((part) => {
        const mesh = new T.Mesh(part.geometry, material)
        mesh.matrixAutoUpdate = false
        clone.add(mesh)
        return { part, mesh }
      })
  })
  const screen = new T.WebGLRenderTarget(width, height)
  const buf = new Uint8Array(width * height * 4)
  function draw(include) {
    for (const [i, group] of models.entries())
      for (const { mesh, part } of group) {
        mesh.visible = i === 0 || include
        mesh.matrix.copy(part.matrixWorld)
      }
    renderer.setRenderTarget(screen)
    renderer.render(clone, w.camera)
    renderer.readRenderTargetPixels(screen, 0, 0, width, height, buf)
    renderer.setRenderTarget(null)
    let own = 0,
      rival = 0
    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i] > 120) own++
      if (buf[i + 2] > 120) rival++
    }
    return { own, rival }
  }
  function sample(
    {
      s = 85,
      u = 0,
      delta = 0,
      side = 0,
      v = 55,
      seat = 0,
      steady = false,
      grid = false,
      camera,
      night = false,
      pair,
      history,
      touch,
    },
    capture = false,
  ) {
    const car = pair ? pair[seat] : { ...start(), s, u, v, dist: s, ticks: 1000 }
    const other = pair
      ? { ...pair[1 - seat], seat: 1 - seat }
      : { ...car, s: s + delta, u: u + side, seat: 1 - seat }
    const trace = (i) => (tick) => history?.[history.length - 1 - (car.ticks - tick)]?.[i]
    w.traffic = { car: other, trace: trace(1 - seat), touch }
    w.night = night
    w.stage(car, grid ? 6.8 : GO, 0, steady, other, history ? trace(seat) : undefined)
    if (camera) viewfinder(w, car, camera, steady)
    if (capture) {
      w.expose(car, other, 0)
      return
    }
    w.cars.vehicle.updateMatrixWorld(true)
    w.cars.ghost.updateMatrixWorld(true)
    const full = draw(false),
      both = draw(true)
    const extent = [w.cars.playerRig, w.cars.solid].map((rig) => {
      const box = new T.Box3()
      const point = new T.Vector3()
      for (const n of rig.children)
        if (n.name && n.isMesh) {
          const attr = n.geometry.attributes.position
          for (let i = 0; i < attr.count; i += 8) {
            point.fromBufferAttribute(attr, i).applyMatrix4(n.matrixWorld).project(w.camera)
            box.expandByPoint(point)
          }
        }
      return [+box.min.x.toFixed(3), +box.max.x.toFixed(3), +box.min.y.toFixed(3), +box.max.y.toFixed(3)]
    })
    return {
      own: both.own,
      other: both.rival,
      total: width * height,
      hidden: +(100 * (1 - both.own / full.own)).toFixed(3),
      extent,
    }
  }
  return sample
}
