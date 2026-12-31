/**
 * EyedropperTool — pick a material up from the model: a click makes the
 * material of the face the current one, and Paint goes on with it (the host
 * switches). It changes nothing in the document, so a locked thing can be
 * asked too. While it hovers, the line beside the cursor names what a click
 * would take.
 *
 * Paint's own Alt-click does the same without leaving Paint.
 */
import { t } from '@lingui/core/macro'
import type { Scene as WasmScene } from '../wasm/loader'
import type { HoverWord, Snap, Tool } from './types'
import type { Ray } from '../viewport/math'
import { MATERIAL_SENTINEL, inheritedMaterialAt } from './PaintTool'

export class EyedropperTool implements Tool {
  readonly name = 'Eyedropper'
  private hovered: string | null = null
  private overFace = false

  constructor(
    private readonly wasmScene: WasmScene,
    private readonly onSample: (id: bigint) => void,
  ) {}

  statusHint(): string {
    return t`Click a face to pick up its material. Paint then goes on with it.`
  }

  hoverHint(): string | null {
    return this.hovered
  }

  hoverTarget(): HoverWord | null {
    return this.overFace ? 'face' : null
  }

  onPointerLeave(): void {
    this.hovered = null
    this.overFace = false
  }

  onPointerMove(_snap: Snap | null, ray: Ray): void {
    const id = this.materialAt(ray)
    this.overFace = id !== null
    if (id === null) this.hovered = null
    else if (id === MATERIAL_SENTINEL) this.hovered = t`No material`
    else {
      const info = this.wasmScene.material_info(id)
      this.hovered = info?.name() ?? null
      info?.free()
    }
  }

  onPointerDown(_snap: Snap | null, ray: Ray): void {
    const id = this.materialAt(ray)
    if (id !== null) this.onSample(id)
  }

  onKey(): void {}

  cancel(): void {
    this.hovered = null
    this.overFace = false
  }

  /** The material shown where the ray lands; null when it hits no face. */
  private materialAt(ray: Ray): bigint | null {
    const pick = this.wasmScene.pick_face(
      ray.origin[0], ray.origin[1], ray.origin[2],
      ray.direction[0], ray.direction[1], ray.direction[2],
    )
    if (pick === undefined) return null
    try {
      const info = this.wasmScene.face_material(pick.object(), pick.face())
      if (info === undefined) return null
      try {
        // The face's own paint, else its Object's, else what its placement
        // hands down: the order in which it is drawn.
        const own = info.face() !== MATERIAL_SENTINEL ? info.face() : info.object_default()
        const instance = pick.instance()
        return own !== MATERIAL_SENTINEL || instance === undefined ? own : inheritedMaterialAt(this.wasmScene, instance, pick.object())
      } finally {
        info.free()
      }
    } finally {
      pick.free()
    }
  }
}
