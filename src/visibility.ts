import * as T from 'three'
import { U } from './course.ts'
import { clamp } from './calendar.ts'

// Progress increases along X by construction. Grouping triangles by week
// gives one contiguous draw range on each batch, without turning one
// guardrail into 53 meshes. Leave a week of overlap on both sides.
const index = (x: number) => clamp(Math.floor(U(x)) + 3, 0, 58)
function indexByWeek(g: T.BufferGeometry) {
  const pos = g.getAttribute('position'),
    indices = g.getIndex()
  if (!indices || !pos || indices.count < 540) return
  const starts = new Uint32Array(60),
    bins = new Uint8Array(indices.count / 3)
  const old = indices.array.slice()
  for (let i = 0; i < old.length; i += 3) {
    const mean = (pos.getX(old[i]) + pos.getX(old[i + 1]) + pos.getX(old[i + 2])) / 3
    const n = index(mean)
    starts[n + 1] += 3
    bins[i / 3] = n
  }
  for (let n = 1; n < starts.length; n++) starts[n] += starts[n - 1]
  const offsets = starts.slice()
  for (let i = 0; i < old.length; i += 3) {
    const n = bins[i / 3],
      j = offsets[n]
    indices.array[j] = old[i]
    indices.array[j + 1] = old[i + 1]
    indices.array[j + 2] = old[i + 2]
    offsets[n] += 3
  }
  return (from: number, to: number) => g.setDrawRange(starts[from], starts[to] - starts[from])
}
export function visibility(batches: T.Object3D[]) {
  const geometry = new Set<T.BufferGeometry>()
  for (const layer of batches)
    layer.traverse((o) => {
      if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || o.userData.horizon) return
      geometry.add(o.geometry)
    })
  const slices = [...geometry].map(indexByWeek).filter((fn) => fn !== undefined)
  let start = -1,
    end = -1
  function set(x: number, high: boolean, overview: boolean, rear = false) {
    const a = overview ? 0 : index(x - (rear ? 813 : high ? 181 : 142)),
      b = overview ? 59 : index(x + (high ? 1080 : 946)) + 1
    if (a === start && b === end) return
    for (const range of slices) range(a, b)
    start = a
    end = b
  }
  return set
}
