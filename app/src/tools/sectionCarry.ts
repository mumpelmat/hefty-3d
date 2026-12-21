/**
 * sectionCarry — section planes carried by Move and Rotate
 * (section-planes.md, phase 1): selected planes move, turn and copy with
 * the rest of the selection, in the gesture's one undo step.
 *
 * A plane moves through the kernel's own `transform_section_plane`, which
 * turns its normal and keeps the side the cut removes. A copy is added at
 * its source's pose (name chosen by the kernel, the source's on/off state
 * kept) and then transformed the same way, so a copy lands exactly where
 * the moved plane would.
 */
import * as THREE from 'three'
import { readSectionPlanes } from '../scenes/scenesModel'
import { EDGE_COLOR_SELECTED } from '../viewport/SceneRenderer'

type V3 = [number, number, number]

/** The kernel calls a carried plane needs. */
export interface SectionCarryScene {
  section_planes_json(): string
  transform_section_plane(id: number, affine: Float64Array): void
  add_section_plane(
    name: string | undefined,
    ox: number, oy: number, oz: number,
    nx: number, ny: number, nz: number,
    active: boolean,
  ): number
}

/** What the host gives a transform tool for its carried planes: the
 *  rectangle each plane's widget draws (world corners, for the ghost), and
 *  where the planes landed (the moved ones or their copies), told before
 *  the tool's own commit callback so the host selects them with the rest. */
export interface SectionHooks {
  outline(id: bigint): readonly V3[] | null
  landed(ids: readonly bigint[]): void
}

/** Move every plane of `ids` through `affine` (row-major 3×4). */
export function transformSections(scene: SectionCarryScene, ids: readonly bigint[], affine: Float64Array): void {
  for (const id of ids) scene.transform_section_plane(Number(id), affine)
}

/** Copy every plane of `ids` once per affine of `affines`, in that order
 *  (all planes for the first affine, then the next). Returns the copies. */
export function copySections(
  scene: SectionCarryScene,
  ids: readonly bigint[],
  affines: readonly Float64Array[],
): bigint[] {
  if (ids.length === 0 || affines.length === 0) return []
  const byId = new Map(readSectionPlanes(scene).map((p) => [p.id, p]))
  const out: bigint[] = []
  for (const affine of affines) {
    for (const id of ids) {
      const p = byId.get(Number(id))
      if (p === undefined) continue
      const [ox, oy, oz] = p.origin
      const [nx, ny, nz] = p.normal
      const copy = scene.add_section_plane(undefined, ox, oy, oz, nx, ny, nz, p.active)
      scene.transform_section_plane(copy, affine)
      out.push(BigInt(copy))
    }
  }
  return out
}

/** The ghost of the carried planes: each widget's rectangle in the
 *  selection color, drawn on top. Null when none has an outline. */
export function buildSectionPreview(
  hooks: Pick<SectionHooks, 'outline'> | null,
  ids: readonly bigint[],
): THREE.LineSegments | null {
  if (hooks === null || ids.length === 0) return null
  const pts: number[] = []
  for (const id of ids) {
    const corners = hooks.outline(id)
    if (corners === null || corners.length < 2) continue
    for (let k = 0; k < corners.length; k++) {
      const a = corners[k]
      const b = corners[(k + 1) % corners.length]
      pts.push(a[0], a[1], a[2], b[0], b[1], b[2])
    }
  }
  if (pts.length === 0) return null
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
  const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: EDGE_COLOR_SELECTED, depthTest: false }))
  line.renderOrder = 999
  // Moved through the tool's transform: its bounding sphere stays put.
  line.frustumCulled = false
  return line
}

/** `mesh` (the rest of the ghost, null: none) with the planes' ghost added,
 *  in one group the tool moves as a whole. */
export function withSectionPreview(
  mesh: THREE.Object3D | null,
  hooks: Pick<SectionHooks, 'outline'> | null,
  ids: readonly bigint[],
): THREE.Object3D | null {
  const planes = buildSectionPreview(hooks, ids)
  if (planes === null) return mesh
  if (mesh === null) return planes
  const group = new THREE.Group()
  group.add(mesh, planes)
  return group
}
