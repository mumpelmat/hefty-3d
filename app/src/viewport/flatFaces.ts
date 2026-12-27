/**
 * flatFaces — the planes a mesh's triangles lie in, for finding flat
 * mirrors. A smooth-shaded surface (a cylinder's wall) has none, however
 * many flat facets it is made of: its normals turn from corner to corner.
 */
import * as THREE from 'three'

export interface FlatFace {
  /** The plane, in the mesh's own coordinates. */
  plane: THREE.Plane
  /** Square meters. */
  area: number
  /** The corners of the box around it, for its size in the view. */
  corners: THREE.Vector3[]
}

/** Triangles that a mesh may have before its planes are not looked for. */
const MAX_TRIANGLES = 60_000
/** Planes kept per material of a mesh, the largest first. */
const MAX_PLANES = 12

/** The flat faces the triangles `start`..`start + count` of the index (or of
 *  the vertices) make up, the largest first. */
export function flatFaces(geometry: THREE.BufferGeometry, start: number, count: number): FlatFace[] {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined
  if (position === undefined) return []
  const index = geometry.getIndex()
  const end = Math.min(start + count, index?.count ?? position.count)
  if ((end - start) / 3 > MAX_TRIANGLES) return []
  const at = (i: number): number => (index === null ? i : index.getX(i))
  const found = new Map<string, { plane: THREE.Plane; area: number; box: THREE.Box3 }>()
  const [a, b, c, ab, ac, n, vn] = Array.from({ length: 7 }, () => new THREE.Vector3())
  for (let i = start; i + 2 < end; i += 3) {
    const [ia, ib, ic] = [at(i), at(i + 1), at(i + 2)]
    a.fromBufferAttribute(position, ia)
    b.fromBufferAttribute(position, ib)
    c.fromBufferAttribute(position, ic)
    n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a))
    const area = n.length() / 2
    if (area < 1e-10) continue
    n.normalize()
    if (normal !== undefined) {
      const smooth = [ia, ib, ic].some((v) => vn.fromBufferAttribute(normal, v).dot(n) < 0.9999)
      if (smooth) continue
    }
    const d = -n.dot(a)
    const key = `${n.x.toFixed(3)},${n.y.toFixed(3)},${n.z.toFixed(3)},${d.toFixed(3)}`.replace(/-0\.000/g, '0.000')
    let f = found.get(key)
    if (f === undefined) {
      f = { plane: new THREE.Plane(n.clone(), d), area: 0, box: new THREE.Box3() }
      found.set(key, f)
    }
    f.area += area
    f.box.expandByPoint(a).expandByPoint(b).expandByPoint(c)
  }
  return [...found.values()]
    .sort((p, q) => q.area - p.area)
    .slice(0, MAX_PLANES)
    .map(({ plane, area, box }) => ({
      plane,
      area,
      corners: [0, 1, 2, 3, 4, 5, 6, 7].map(
        (k) => new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z),
      ),
    }))
}
