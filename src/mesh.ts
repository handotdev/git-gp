import * as T from 'three'
import { offset, type Knot } from './course.ts'
export type Point = { x: number; y: number; z: number }
export class MeshBuilder {
  positions: number[] = []
  normals: number[] = []
  colors: number[] = []
  tex: number[] = []
  indices: number[] = []
  color = new T.Color()
  normal = new T.Vector3(0, 1, 0)
  material(c: T.ColorRepresentation) {
    this.color.set(c)
    return this
  }
  point(p: Point, u = 0, v = 0) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(this.color.r, this.color.g, this.color.b)
    this.normals.push(this.normal.x, this.normal.y, this.normal.z)
    this.tex.push(u, v)
  }
  face(a: Point, b: Point, c: Point, d: Point, u = 1, v = 1) {
    const i = this.positions.length / 3
    this.normal.subVectors(b, a).cross(new T.Vector3().subVectors(c, a)).normalize()
    this.point(a)
    this.point(b, u, 0)
    this.point(c, u, v)
    this.indices.push(i, i + 1, i + 2)
    // A shared endpoint denotes a triangle fan, e.g. the calendar roofs
    // and the distant cliffs. Avoid submitting a second zero-area triangle.
    if (d !== a && d !== c) {
      this.point(d, 0, v)
      this.indices.push(i, i + 2, i + 3)
    }
  }
  box(center: Point, w: number, h: number, d: number, yaw = 0) {
    const a = { x: (Math.cos(yaw) * w) / 2, y: 0, z: (Math.sin(yaw) * w) / 2 }
    const b = { x: (-Math.sin(yaw) * d) / 2, y: 0, z: (Math.cos(yaw) * d) / 2 }
    const pt = (i: number, j: number, k: number) => ({
      x: center.x + a.x * i + b.x * k,
      y: center.y + (h * j) / 2,
      z: center.z + a.z * i + b.z * k,
    })
    const p = pt(-1, -1, -1),
      q = pt(1, -1, -1),
      r = pt(1, -1, 1),
      s = pt(-1, -1, 1)
    const P = pt(-1, 1, -1),
      Q = pt(1, 1, -1),
      R = pt(1, 1, 1),
      S = pt(-1, 1, 1)
    this.face(P, S, R, Q)
    this.face(p, q, r, s)
    this.face(s, r, R, S)
    this.face(q, p, P, Q)
    this.face(p, s, S, P)
    this.face(r, q, Q, R)
  }
  beam(from: Point, to: Point, r: number, n = 6, r2 = r) {
    const a = new T.Vector3().copy(from),
      b = new T.Vector3().copy(to)
    const z = b.clone().sub(a).normalize(),
      x = z
        .clone()
        .cross(Math.abs(z.y) > 0.99 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0))
        .normalize()
    const y = z.clone().cross(x)
    const at = (i: number) =>
      x
        .clone()
        .multiplyScalar(Math.cos((i * 2 * Math.PI) / n))
        .addScaledVector(y, Math.sin((i * 2 * Math.PI) / n))
    for (let i = 0; i < n; i++) {
      const p = at(i),
        q = at(i + 1)
      this.face(
        a.clone().addScaledVector(p, r),
        a.clone().addScaledVector(q, r),
        b.clone().addScaledVector(q, r2),
        b.clone().addScaledVector(p, r2),
      )
    }
  }
  strip(a: Knot, b: Knot, l: number, r: number, yl = 0, yr = yl) {
    this.face(offset(a, l, yl), offset(a, r, yr), offset(b, r, yr), offset(b, l, yl))
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.tex, 2))
    g.setIndex(this.indices)
    return g
  }
  mesh(mat: T.Material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })) {
    const m = new T.Mesh(this.geometry(), mat)
    m.receiveShadow = true
    return m
  }
}
