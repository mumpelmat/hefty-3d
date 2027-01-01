/**
 * SelectionFillLayer — the light tint over a selected face: the fill of a
 * selected drawn shape, and single faces of an open solid. A whole object,
 * group, component or drawing is not tinted; the selected edges
 * `SceneRenderer` recolors say it is selected.
 *
 * `sync` runs before every frame and takes over the section cuts in force.
 * A selection over `SELECTION_FILL_MAX_PARTS` faces or
 * `SELECTION_FILL_MAX_VERTICES` vertices keeps its edges only. Purely visual:
 * never pickable, never a snap participant, and left out of prints, exports
 * and captured pictures.
 */
import * as THREE from 'three'
import { FACE_CUE_TINT_OPACITY } from './FaceCueLayer'
import { FACE_CUE_MAX_VERTICES } from './faceCueGeometry'
import { DEPTH_BIAS } from './depthPolicy'

export const SELECTION_FILL_MAX_VERTICES = FACE_CUE_MAX_VERTICES
export const SELECTION_FILL_MAX_PARTS = 1_000

export class SelectionFillLayer {
  readonly group = new THREE.Group()
  private readonly material: THREE.MeshBasicMaterial

  constructor(color: number) {
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- three.js object name
    this.group.name = 'SelectionFill'
    this.material = new THREE.MeshBasicMaterial({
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
  }

  /** How many faces are tinted right now (observe-only, for tests). */
  get partCount(): number {
    return this.group.children.length
  }

  /** Tint `faces`, each flat world `x,y,z` triangles. */
  set(faces: readonly Float32Array[]): void {
    this._clear()
    const shown = faces.filter((f) => f.length >= 9)
    const vertices = shown.reduce((n, f) => n + f.length / 3, 0)
    if (shown.length > SELECTION_FILL_MAX_PARTS || vertices > SELECTION_FILL_MAX_VERTICES) return
    for (const positions of shown) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const mesh = new THREE.Mesh(geometry, this.material)
      mesh.matrixAutoUpdate = false
      mesh.frustumCulled = false
      // Under the hover cues and the gesture previews.
      mesh.renderOrder = 2
      mesh.raycast = () => { /* never pickable */ }
      this.group.add(mesh)
    }
  }

  /** Cut the tint where the section planes cut the model now. */
  sync(clips: THREE.Plane[]): void {
    const had = this.material.clippingPlanes?.length ?? 0
    this.material.clippingPlanes = clips.length > 0 ? clips : null
    if (had !== clips.length) this.material.needsUpdate = true
  }

  dispose(): void {
    this._clear()
    this.material.dispose()
  }

  private _clear(): void {
    for (const mesh of this.group.children) (mesh as THREE.Mesh).geometry.dispose()
    this.group.clear()
  }
}
