/**
 * solidCornerDrag — the shared parts of dragging a SOLID'S OWN corner or
 * edge (the solid-corner-move one-pager), used by the Edit Vertex tool.
 *
 * A corner moves alone; an edge moves both its corners together. The faces
 * around them fold where they leave their plane, as SketchUp folds a face
 * when one of its corners lifts (`move_solid_vertices`). The kernel's dry
 * run (`move_solid_vertices_preview`) is the drag's ghost AND its verdict:
 * a destination that would make the solid pass through itself answers a
 * code, and the tool shows the ghost red and does not take the click
 * (ledger `solid_move_self_intersects`, prevented: `Edit Vertex:blocked`).
 *
 * Only a world object's corners grab (`is_solid_corner` holds the kernel's
 * reach gate: visible, unlocked, watertight, not inside a closed
 * component). A corner seen through a placed instance never grabs.
 */

import * as THREE from 'three'
import type { HoverWord, Snap } from './types'
import type { Scene as WasmScene } from '../wasm/loader'
import { parseKernelErrorCode } from '../kernelErrors'
import { buildMeshPreview } from './meshPreview'
import { PREVIEW_PUSHPULL_FALLBACK, PREVIEW_PUSHPULL_TOKEN, readPreviewTint } from './previewTint'
import { cueColors } from './FollowMeTool'

export type Vec3 = [number, number, number]

/** A solid's corner (one point), edge (its two corners) or face (every
 *  corner of it) picked up. */
export interface SolidGrab {
  object: bigint
  /** The corners that move, in world coordinates. */
  points: Vec3[]
  /** Where the drag started: the corner, or the point on the edge. */
  base: Vec3
  /** What was picked up, for the status line. */
  kind: 'corner' | 'edge' | 'face'
}

/** The slice of the wasm Scene this module needs (tests pass a stub). */
export type SolidMoveScene = Pick<
  WasmScene,
  'is_solid_corner' | 'edge_endpoints' | 'move_solid_vertices_preview' | 'move_solid_vertices'
> & Partial<Pick<WasmScene, 'solid_face_corners'>>

/** What the cursor chip calls a part `grabSolid` picks up. */
export function solidGrabWord(kind: SolidGrab['kind']): HoverWord {
  return kind === 'edge' ? 'line' : kind
}

/**
 * The solid corner, edge or face a click with `snap` takes, or null. A
 * corner on an endpoint snap of an object's vertex; an edge on a snap that
 * lies on an object's edge whose two ends are both corners; a face on a
 * snap on an object's face (only when `faces` is set), all its corners
 * moving together.
 */
export function grabSolid(scene: SolidMoveScene, snap: Snap | null, faces = false): SolidGrab | null {
  if (snap === null || snap.object === undefined || snap.instance !== undefined) return null
  const object = snap.object
  const at: Vec3 = [snap.x, snap.y, snap.z]
  if (snap.kind === 'endpoint' && scene.is_solid_corner(object, at[0], at[1], at[2])) {
    return { object, points: [at], base: at, kind: 'corner' }
  }
  if (snap.elementKind === 'edge' && snap.element !== undefined) {
    const ends = scene.edge_endpoints(object, snap.element)
    if (ends === undefined || ends.length < 6) return null
    const a: Vec3 = [ends[0], ends[1], ends[2]]
    const b: Vec3 = [ends[3], ends[4], ends[5]]
    if (!scene.is_solid_corner(object, a[0], a[1], a[2])) return null
    if (!scene.is_solid_corner(object, b[0], b[1], b[2])) return null
    return { object, points: [a, b], base: at, kind: 'edge' }
  }
  if (faces && snap.elementKind === 'face' && snap.element !== undefined && scene.solid_face_corners !== undefined) {
    const flatCorners = scene.solid_face_corners(object, snap.element)
    const points: Vec3[] = []
    for (let i = 0; i + 2 < flatCorners.length; i += 3) {
      const p: Vec3 = [flatCorners[i], flatCorners[i + 1], flatCorners[i + 2]]
      if (!scene.is_solid_corner(object, p[0], p[1], p[2])) return null
      points.push(p)
    }
    return points.length >= 3 ? { object, points, base: at, kind: 'face' } : null
  }
  return null
}

function flat(points: readonly Vec3[]): Float64Array {
  const out = new Float64Array(points.length * 3)
  points.forEach((p, i) => { out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2] })
  return out
}

/** The kernel's verdict and ghost for moving `grab` to `dest`. */
export interface SolidPreview {
  /** The solid as it would be, tinted; null when the kernel refused. */
  ghost: THREE.Group | null
  /** The refusal's code, or null when the move is valid. */
  blocked: string | null
}

/**
 * Ask the kernel what moving `grab` to `dest` would make, without changing
 * anything. A refusal comes back as its code, never as a throw.
 */
export function previewSolidMove(scene: SolidMoveScene, grab: SolidGrab, dest: Vec3): SolidPreview {
  const d: Vec3 = [dest[0] - grab.base[0], dest[1] - grab.base[1], dest[2] - grab.base[2]]
  try {
    const mesh = scene.move_solid_vertices_preview(grab.object, flat(grab.points), d[0], d[1], d[2])
    const ghost = buildMeshPreview(mesh, readPreviewTint(PREVIEW_PUSHPULL_TOKEN, PREVIEW_PUSHPULL_FALLBACK))
    return { ghost, blocked: null }
  } catch (err) {
    return { ghost: null, blocked: parseKernelErrorCode(err) ?? 'Unknown' }
  }
}

/** Recolor a ghost's faces to the blocked cue (its contour keeps its color),
 *  so the last valid shape reads red while the drag is refused. */
export function tintBlocked(ghost: THREE.Object3D): void {
  const red = cueColors().blocked
  ghost.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial) {
      o.material.color.setHex(red)
    }
  })
}

/** A red line from the start of the drag to where the cursor is, shown with
 *  a blocked ghost so the refused destination itself reads. */
export function blockedLine(from: Vec3, to: Vec3): THREE.LineSegments {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...from, ...to]), 3))
  const mat = new THREE.LineBasicMaterial({ color: cueColors().blocked, depthTest: false })
  const line = new THREE.LineSegments(geo, mat)
  line.renderOrder = 998
  return line
}

/** Move `grab` to `dest` (one undo step, "Move"). Throws the kernel's typed
 *  error when it refuses; the document is untouched then. */
export function commitSolidMove(scene: SolidMoveScene, grab: SolidGrab, dest: Vec3): void {
  const d: Vec3 = [dest[0] - grab.base[0], dest[1] - grab.base[1], dest[2] - grab.base[2]]
  scene.move_solid_vertices(grab.object, flat(grab.points), d[0], d[1], d[2]).free()
}
