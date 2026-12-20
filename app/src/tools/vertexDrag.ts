/**
 * vertexDrag — the shared parts of dragging ONE drawing vertex, used by the
 * Edit Vertex tool and by Move when its click lands on a point of the
 * drawing (SketchUp's Move on a hovered endpoint).
 *
 * The drawing on a plane is the same whether it lives on the ground, in a
 * free sketch, or on a solid's face (docs/agents/ARCHITECTURE.md 2.4), so a
 * vertex is picked from the plane's `plane_units_json` listing and moved by
 * ONE draft on that context (`draft_move_vertex`), which arranges where it
 * lands exactly as drawing those lines there would. A solid's own corners
 * are not drawing vertices and never pick here: Edit Vertex takes those
 * through solidCornerDrag.ts.
 */

import { t } from '@lingui/core/macro'
import * as THREE from 'three'
import type { Ray } from '../viewport/math'
import type { Scene as WasmScene } from '../wasm/loader'
import { runDraft } from './draftCommit'
import { ctxOfFace, ctxOfSketchUnits, planeOfCtxIn, readPlaneUnits, type PlaneUnitsScene } from './planeUnits'

/** Fraction of the pick depth within which the ray counts as ON a vertex
 *  (about eight pixels at the default view). */
export const VERTEX_PICK_FRACTION = 0.01
/** Distance (meters) within which two listed endpoints are the same vertex. */
export const VERTEX_EPSILON = 1e-6
/** Ghost line color — matches the sketch preview ghost used by Move. */
const SKETCH_LINE_COLOR = 0x2266cc

export type Vec3 = [number, number, number]

/** A drawing vertex picked up for a drag. */
export interface VertexGrab {
  /** The plane context the vertex was listed under (the draft's context). */
  ctx: string
  /** The vertex's position. */
  base: Vec3
  /** Other endpoints of the edges incident to `base`, captured at pick time. */
  incidentOthers: Vec3[]
  /** The context's plane, point + unit normal: the drag stays on it. */
  plane: { point: Vec3; normal: Vec3 }
}

export function sameVertex(a: Vec3, b: Vec3): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < VERTEX_EPSILON
}

/**
 * The drawing vertex under `ray`, with the context it lives in. A free
 * sketch's vertex first (`pick_sketch_vertex` — ground sketches and any
 * plane), else the nearest vertex of the drawing on the face under the
 * cursor, within a pixel-sized world tolerance of the ray. A face seen
 * through a placed component instance is not editable here.
 */
export function pickDrawingVertex(scene: WasmScene, ray: Ray): { ctx: string; base: Vec3 } | null {
  const pick = scene.pick_sketch_vertex(
    ray.origin[0], ray.origin[1], ray.origin[2],
    ray.direction[0], ray.direction[1], ray.direction[2],
  )
  if (pick !== undefined) {
    let sketch: bigint
    let base: Vec3
    try {
      sketch = pick.sketch()
      base = [pick.x(), pick.y(), pick.z()]
    } finally {
      pick.free()
    }
    const ctx = ctxOfSketchUnits(scene, sketch, null)
    return ctx === null ? null : { ctx, base }
  }

  const face = scene.pick_face(
    ray.origin[0], ray.origin[1], ray.origin[2],
    ray.direction[0], ray.direction[1], ray.direction[2],
  )
  if (face === undefined) return null
  let object: bigint, faceId: bigint, instance: bigint | undefined, depth: number
  try {
    object = face.object()
    faceId = face.face()
    instance = face.instance()
    depth = face.depth()
  } finally {
    face.free()
  }
  if (instance !== undefined) return null
  const ctx = ctxOfFace(scene, object, faceId, null)
  if (ctx === null) return null
  const pu = readPlaneUnits(scene as unknown as PlaneUnitsScene, ctx)
  if (pu === null) return null
  const tol = VERTEX_PICK_FRACTION * Math.max(depth, 0)
  const dir = ray.direction
  const dlen = Math.hypot(dir[0], dir[1], dir[2])
  if (!(dlen > 0)) return null
  let best: { d: number; p: Vec3 } | null = null
  for (const u of pu.units) {
    for (const e of u.edges) {
      for (const p of [e.a, e.b]) {
        // Distance from the vertex to the ray.
        const vx = p[0] - ray.origin[0], vy = p[1] - ray.origin[1], vz = p[2] - ray.origin[2]
        const s = Math.max(0, (vx * dir[0] + vy * dir[1] + vz * dir[2]) / (dlen * dlen))
        const d = Math.hypot(vx - dir[0] * s, vy - dir[1] * s, vz - dir[2] * s)
        if (d <= tol && (best === null || d < best.d)) best = { d, p: [p[0], p[1], p[2]] }
      }
    }
  }
  return best === null ? null : { ctx, base: best.p }
}

/**
 * The listing's edges with an endpoint ~= `base`, collecting each one's
 * OTHER endpoint. Seeds the incident-edge ghost without a second kernel
 * round-trip for topology.
 */
export function incidentOthersOf(scene: WasmScene, ctx: string, base: Vec3): Vec3[] {
  const pu = readPlaneUnits(scene as unknown as PlaneUnitsScene, ctx)
  const others: Vec3[] = []
  if (pu === null) return others
  for (const u of pu.units) {
    for (const e of u.edges) {
      const a: Vec3 = [e.a[0], e.a[1], e.a[2]]
      const b: Vec3 = [e.b[0], e.b[1], e.b[2]]
      if (sameVertex(a, base)) others.push(b)
      else if (sameVertex(b, base)) others.push(a)
    }
  }
  return others
}

/** Pick up the drawing vertex under `ray` for a drag, or null on a miss
 *  (a stale context is a miss, never a silent ground fallback). */
export function grabDrawingVertex(scene: WasmScene, ray: Ray): VertexGrab | null {
  const hit = pickDrawingVertex(scene, ray)
  if (hit === null) return null
  const pl = planeOfCtxIn(scene, hit.ctx)
  if (pl === null) return null
  return {
    ctx: hit.ctx,
    base: hit.base,
    incidentOthers: incidentOthersOf(scene, hit.ctx, hit.base),
    plane: { point: [pl.point[0], pl.point[1], pl.point[2]], normal: [pl.normal[0], pl.normal[1], pl.normal[2]] },
  }
}

/**
 * The drag's ghost: one line segment per incident edge, from its captured
 * OTHER endpoint to `cursor`; a small crosshair at `cursor` when the vertex
 * has no incident edges.
 */
export function buildVertexGhost(grab: VertexGrab, cursor: Vec3): THREE.LineSegments {
  const pts: number[] = []
  if (grab.incidentOthers.length > 0) {
    for (const other of grab.incidentOthers) {
      pts.push(other[0], other[1], other[2], cursor[0], cursor[1], cursor[2])
    }
  } else {
    const h = 0.05
    pts.push(
      cursor[0] - h, cursor[1], cursor[2], cursor[0] + h, cursor[1], cursor[2],
      cursor[0], cursor[1] - h, cursor[2], cursor[0], cursor[1] + h, cursor[2],
      cursor[0], cursor[1], cursor[2] - h, cursor[0], cursor[1], cursor[2] + h,
    )
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
  const mat = new THREE.LineBasicMaterial({ color: SKETCH_LINE_COLOR, depthTest: false })
  return new THREE.LineSegments(geo, mat)
}

export function disposeVertexGhost(ghost: THREE.LineSegments): void {
  ghost.geometry.dispose()
  if (ghost.material instanceof THREE.Material) ghost.material.dispose()
  ghost.parent?.remove(ghost)
}

/** Move the grabbed vertex to `dest` in ONE draft on its context (one undo
 *  step). Throws the kernel's typed error when it refuses; the draft is
 *  cancelled then and the document is untouched. */
export function commitVertexMove(scene: WasmScene, grab: VertexGrab, dest: Vec3): void {
  const { base } = grab
  runDraft(scene, { kind: 'ctx', ctx: grab.ctx }, t`Move vertex`, (d) => {
    scene.draft_move_vertex(d, base[0], base[1], base[2], dest[0], dest[1], dest[2])
  })
}
