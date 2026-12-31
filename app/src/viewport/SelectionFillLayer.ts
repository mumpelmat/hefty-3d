/**
 * SelectionFillLayer — the light tint over the faces of what is selected,
 * beside the selected edges `SceneRenderer` recolors: solids, component
 * placements, drawn shapes with a fill, and single faces of an open solid.
 *
 * It copies no solid: a selected object's own face geometry is drawn a second
 * time with a flat translucent material, and a placement's shared member
 * geometry once per placement. `sync` runs before every frame and re-reads
 * what the renderer draws right now, so a tint follows its object through an
 * edit, a hide or an isolation without anything having to announce the change.
 *
 * A selection over `SELECTION_FILL_MAX_PARTS` parts or
 * `SELECTION_FILL_MAX_VERTICES` vertices keeps its edges only (Select All in a
 * large model). Purely visual: never pickable, never a snap participant, and
 * left out of prints, exports and captured pictures.
 */
import * as THREE from 'three'
import { FACE_CUE_TINT_OPACITY } from './FaceCueLayer'
import { FACE_CUE_MAX_VERTICES } from './faceCueGeometry'
import { DEPTH_BIAS } from './depthPolicy'

export const SELECTION_FILL_MAX_VERTICES = FACE_CUE_MAX_VERTICES
export const SELECTION_FILL_MAX_PARTS = 1_000

/** What to tint. */
export interface SelectionFills {
  objects: readonly bigint[]
  /** Whole component placements. */
  instances: readonly bigint[]
  /** Members of the placement being edited. */
  members: { instance: bigint; ids: readonly bigint[] } | null
  /** Loose triangles, flat world `x,y,z`: drawn shapes and single faces. */
  triangles: readonly Float32Array[]
}

export const NO_SELECTION_FILLS: SelectionFills = { objects: [], instances: [], members: null, triangles: [] }

/** Where the faces drawn right now come from; the Viewport backs it with the
 *  renderer. `null` for anything hidden or gone. */
export interface SelectionFillSource {
  objectFaces(object: bigint): THREE.Mesh | null
  placementFaces(
    instance: bigint,
    member?: bigint,
  ): readonly { positions: Float32Array; indices: Uint32Array; matrixWorld: THREE.Matrix4 }[] | null
  clipPlanes(): THREE.Plane[]
  /** The selection color of a node: orange, or the locked red. */
  color(kind: 'object' | 'instance', id: bigint): number
  /** The color of the loose triangles. */
  plainColor: number
}

interface Part {
  geometry: THREE.BufferGeometry
  matrix: THREE.Matrix4
  color: number
}

const IDENTITY = new THREE.Matrix4()

export class SelectionFillLayer {
  readonly group = new THREE.Group()
  private fills: SelectionFills = NO_SELECTION_FILLS
  private readonly materials = new Map<number, THREE.MeshBasicMaterial>()
  /** Geometry this layer made itself, by the position array it wraps. */
  private owned = new Map<Float32Array, THREE.BufferGeometry>()

  constructor() {
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- three.js object name
    this.group.name = 'SelectionFill'
  }

  /** How many parts are tinted right now (observe-only, for tests). */
  get partCount(): number {
    return this.group.children.length
  }

  set(fills: SelectionFills): void {
    this.fills = fills
  }

  /** Bring the tint in line with what `source` draws now. */
  sync(source: SelectionFillSource): void {
    const { objects, instances, members, triangles } = this.fills
    if (this.group.children.length === 0 && objects.length === 0 && instances.length === 0 && members === null && triangles.length === 0) return
    const kept = new Map<Float32Array, THREE.BufferGeometry>()
    const parts = this._collect(source, kept) ?? []
    if (parts.length === 0) kept.clear()
    for (const [key, geometry] of this.owned) if (!kept.has(key)) geometry.dispose()
    this.owned = kept

    const clips = source.clipPlanes()
    while (this.group.children.length > parts.length) this.group.remove(this.group.children[this.group.children.length - 1])
    parts.forEach((part, i) => {
      let mesh = this.group.children[i] as THREE.Mesh | undefined
      if (mesh === undefined) {
        mesh = new THREE.Mesh()
        mesh.matrixAutoUpdate = false
        mesh.frustumCulled = false
        // Under the hover cues and the gesture previews.
        mesh.renderOrder = 2
        mesh.raycast = () => { /* never pickable */ }
        this.group.add(mesh)
      }
      mesh.geometry = part.geometry
      mesh.material = this._material(part.color, clips)
      mesh.matrix.copy(part.matrix)
      mesh.matrixWorldNeedsUpdate = true
    })
  }

  dispose(): void {
    this.group.clear()
    for (const g of this.owned.values()) g.dispose()
    this.owned.clear()
    for (const m of this.materials.values()) m.dispose()
    this.materials.clear()
  }

  /** The parts to draw, or null when there are too many. */
  private _collect(source: SelectionFillSource, kept: Map<Float32Array, THREE.BufferGeometry>): Part[] | null {
    const parts: Part[] = []
    let vertices = 0
    const add = (part: Part): boolean => {
      parts.push(part)
      vertices += part.geometry.getAttribute('position')?.count ?? 0
      return parts.length <= SELECTION_FILL_MAX_PARTS && vertices <= SELECTION_FILL_MAX_VERTICES
    }
    const wrap = (positions: Float32Array, indices: Uint32Array | null): THREE.BufferGeometry => {
      let geometry = kept.get(positions) ?? this.owned.get(positions)
      if (geometry === undefined) {
        geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        if (indices !== null) geometry.setIndex(new THREE.BufferAttribute(indices, 1))
      }
      kept.set(positions, geometry)
      return geometry
    }
    for (const id of this.fills.objects) {
      const mesh = source.objectFaces(id)
      if (mesh === null) continue
      mesh.updateWorldMatrix(true, false)
      if (!add({ geometry: mesh.geometry, matrix: mesh.matrixWorld, color: source.color('object', id) })) return null
    }
    const { members } = this.fills
    const placements: [bigint, bigint | undefined][] = [
      ...this.fills.instances.map((id): [bigint, undefined] => [id, undefined]),
      ...(members === null ? [] : members.ids.map((id): [bigint, bigint] => [members.instance, id])),
    ]
    for (const [instance, member] of placements) {
      for (const p of source.placementFaces(instance, member) ?? []) {
        if (p.positions.length === 0) continue
        if (!add({ geometry: wrap(p.positions, p.indices), matrix: p.matrixWorld, color: source.color('instance', instance) })) return null
      }
    }
    for (const t of this.fills.triangles) {
      if (t.length < 9) continue
      if (!add({ geometry: wrap(t, null), matrix: IDENTITY, color: source.plainColor })) return null
    }
    return parts
  }

  private _material(color: number, clips: THREE.Plane[]): THREE.MeshBasicMaterial {
    let mat = this.materials.get(color)
    if (mat === undefined) {
      mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: FACE_CUE_TINT_OPACITY,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: DEPTH_BIAS.SELECTION_FILL,
        polygonOffsetUnits: DEPTH_BIAS.SELECTION_FILL,
      })
      this.materials.set(color, mat)
    }
    const had = mat.clippingPlanes?.length ?? 0
    mat.clippingPlanes = clips.length > 0 ? clips : null
    if (had !== clips.length) mat.needsUpdate = true
    return mat
  }
}
