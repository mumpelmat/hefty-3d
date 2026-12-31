/**
 * EditVertexTool — drag a single vertex of the drawing on a plane to a new
 * position. Incident edges stretch to follow. The plane is the drafting
 * context (docs/design/unified-drafting.md): the drawing is the same whether
 * it lives on the ground, in a free sketch, or on a solid's face, so the
 * vertex is picked from the plane's `plane_units_json` listing and moved by
 * ONE draft on that context (`draft_move_vertex`). A drag clear of other
 * geometry moves the point in place; a drag that lands on a point, or makes
 * an edge touch, cross, or run along another, re-arranges the drawing like
 * drawing those lines there. The refusals left are structural (an edge
 * collapsing onto its other end, a destination off the plane, a pinch) and a
 * drag that would move a SOLID'S OWN edge (`DraftBoundaryEdgeTouched`, raised
 * when the draft ends — the document stays untouched); all surface as a
 * toast.
 *
 * A SOLID'S OWN corner or edge (solidCornerDrag.ts) is taken when no
 * drawing vertex is under the click: the snap names the corner (an endpoint
 * snap) or the edge, the drag is free in 3D (arrow keys lock an axis), and
 * the ghost is the kernel's dry run of the fold. A destination the kernel
 * refuses (the solid would pass through itself) shows the ghost red with
 * the reason in the status line, and the click there is not taken.
 *
 * Gesture (two-click, mirrors MoveTool's idle/base machine):
 *   1. idle  onPointerDown : ray-pick a drawing vertex — a free sketch's
 *      (`pick_sketch_vertex`), else one of the drawing on the face under the
 *      cursor. A hit seeds the gesture (`{ ctx, base }`) and builds a ghost
 *      preview; a miss is a no-op (idle has no destination to act on).
 *   2. base  onPointerMove : the ghost follows the resolved snap; reports the
 *      live base→cursor distance as the measurement readout.
 *   3. base  onPointerDown : if the destination ~= base (no move), just reset
 *      to idle (a click-without-drag is a cancel, not a zero-length move).
 *      Otherwise commit one draft on the vertex's context, which ARRANGES
 *      like a draw (a drag onto other lines splits and merges with them; the
 *      regions re-form). A thrown kernel error is toasted and the drawing
 *      stays as it was — the gesture always resets to idle afterward either
 *      way.
 *   4. Escape cancels the gesture (ghost cleared, back to idle).
 *
 * Ghost preview (vertexDrag.ts): only ONE vertex moves, so the whole-drawing translate clone
 * would be wrong here. Instead this rebuilds just the INCIDENT edges: the
 * listing's edges with an endpoint ~= `base` (within `VERTEX_EPSILON`) give
 * their OTHER endpoint, and a line is drawn from each to the current cursor
 * position. A vertex with no incident edges draws only a crosshair.
 */

import { t } from '@lingui/core/macro'
import * as THREE from 'three'
import type { HoverWord, Tool, Snap, EditContext, OnMeasurement, SnapConstraint } from './types'
import { editContextEq } from './types'
import type { Ray } from '../viewport/math'
import type { Scene as WasmScene } from '../wasm/loader'
import { parseKernelErrorCode, kernelErrorMessage } from '../kernelErrors'
import { arrowToAxis } from './moveInput'
import {
  blockedLine,
  commitSolidMove,
  grabSolid,
  previewSolidMove,
  solidGrabWord,
  tintBlocked,
  type SolidGrab,
} from './solidCornerDrag'
import { formatLength } from '../settings/units'
import { displayedLength, isFreePick } from './displayedValue'
import {
  VERTEX_EPSILON,
  buildVertexGhost,
  commitCornerMove,
  commitVertexMove,
  disposeVertexGhost,
  grabVertex,
  pickDrawingVertex,
  sameVertex,
  vertexLock,
  type VertexGrab,
} from './vertexDrag'
import { VertexAlign } from './vertexAlign'
import type { LockHint } from '../lock/lockModel'

export type OnVertexMoveCommit = () => void
export type OnToast = (message: string, code?: string) => void

type Stage =
  | { kind: 'idle' }
  | ({ kind: 'base' } & VertexGrab)
  | {
      kind: 'solid'
      grab: SolidGrab
      /** The refusal code for the current destination, or null. */
      blocked: string | null
    }

export class EditVertexTool implements Tool {
  readonly name = 'Edit Vertex'

  /** Live status-bar guidance for the current stage (see Tool.statusHint). */
  statusHint(): string {
    if (this.stage.kind === 'solid') {
      if (this.stage.blocked !== null) return kernelErrorMessage(this.stage.blocked, '')
      return this.stage.grab.kind === 'corner'
        ? t`Click where the corner should go — the faces around it fold. Arrow keys lock an axis.`
        : t`Click where the edge should go — the faces around it fold. Arrow keys lock an axis.`
    }
    if (this.stage.kind === 'base') return t`Click where the point should go — its lines follow.`
    if (this.hoverSolid === 'corner') return t`Click to pick up this corner of the solid.`
    if (this.hoverSolid === 'edge') return t`Click to pick up this edge of the solid.`
    return t`Click a point of a drawing, or a corner or edge of a solid, to pick it up.`
  }

  /** What a click in idle would take from the solid under the cursor. */
  private hoverSolid: SolidGrab['kind'] | null = null
  /** Axis lock of a solid drag (0 = red, 1 = green, 2 = blue). */
  private lockAxis: 0 | 1 | 2 | null = null

  private stage: Stage = { kind: 'idle' }
  /** The ray of the last idle hover and the lock hint of the point under it. */
  private _hoverRay: Ray | null = null
  private _hoverLock: LockHint | null = null
  /** A drawing's point is under the cursor. */
  private _hoverPoint = false
  private _editContext: EditContext = { kind: 'top' }
  private preview: THREE.Group
  private wasmScene: WasmScene
  private onCommit: OnVertexMoveCommit
  private onToast: OnToast
  private onMeasurementCb: OnMeasurement

  /** The drag's ghost: the incident-edge lines of a drawing vertex, or the
   *  kernel's preview of a solid (plus a red line while it is blocked). */
  private ghost: THREE.Object3D | null = null
  private blockedRay: THREE.LineSegments | null = null

  /** Lines the dragged point up with the other corners on its plane. */
  private readonly align = new VertexAlign()
  /** The snap the cue draws when alignment decided the point, else null
   *  (`Viewport.toolSnapForCues`). */
  lastSnap: Snap | null = null

  /** Live pixel-scale feed (`Tool.updateDiskScale`). */
  updateDiskScale(camera: THREE.Camera, worldPerPixel: (dist: number) => number): void {
    this.align.updateScale(camera, worldPerPixel)
  }

  /** Points rested on while another tool was active are forgotten. */
  activate(): void {
    this.align.forget()
  }

  /** A free drawing's point moves as Move's does (`commitCornerMove`): it may
   *  leave its plane to join a point snapped on another one, and a drag onto
   *  its neighbor welds the two. Drawing on a solid stays on its face, and a
   *  point inside a placed component on its plane. */
  private _movesFreely(grab: VertexGrab): boolean {
    return grab.free && grab.incident.length > 0 && this._editContext.kind !== 'instance'
  }

  constructor(
    wasmScene: WasmScene,
    previewGroup: THREE.Group,
    onCommit: OnVertexMoveCommit,
    onToast: OnToast,
    onMeasurement: OnMeasurement = () => { /* no-op */ },
  ) {
    this.wasmScene = wasmScene
    this.preview = previewGroup
    this.onCommit = onCommit
    this.onToast = onToast
    this.onMeasurementCb = onMeasurement
  }

  // ── Tool interface ──────────────────────────────────────────────────────

  /** While dragging, constrain destination snapping to the picked vertex's
   *  own sketch plane — otherwise a rotated sketch's vertex would resolve to
   *  ground and the kernel would refuse the drag as off-plane
   *  (PointOffPlane; see Viewport's `'snapConstraint' in activeTool` duck
   *  type, the OffsetTool/LineTool precedent). A free drawing's point also
   *  reaches a point snapped off its plane. Idle has no plane to offer. */
  snapConstraint(): SnapConstraint | null {
    if (this.stage.kind === 'solid') {
      // A solid's corner moves freely in 3D: infer from where it started,
      // and hold to a locked axis.
      const c: SnapConstraint = { anchor: this.stage.grab.base }
      if (this.lockAxis !== null) c.lockAxis = this.lockAxis
      return c
    }
    if (this.stage.kind !== 'base') return null
    const c: SnapConstraint = { constraintPlane: this.stage.plane }
    if (this._movesFreely(this.stage)) c.offPlanePoints = true
    return c
  }

  /** A locked point cannot be picked up; the line beside the cursor says so. */
  hoverHint(): string | null {
    return this.stage.kind === 'idle' ? (this._hoverLock?.message ?? null) : null
  }

  hoverTarget(): HoverWord | null | undefined {
    if (this.stage.kind !== 'idle') return undefined
    if (this._hoverPoint || this.hoverSolid === 'corner') return 'corner'
    return this.hoverSolid === null ? null : solidGrabWord(this.hoverSolid)
  }

  onPointerLeave(): void {
    this._hoverRay = null
    this._hoverLock = null
    this._hoverPoint = false
    this.hoverSolid = null
  }

  /** A lock or unlock changes what the resting cursor is over. */
  onDocumentChanged(): void {
    if (this.stage.kind === 'idle' && this._hoverRay !== null) this._hover(this._hoverRay)
  }

  private _hover(ray: Ray): void {
    this._hoverRay = ray
    const hit = pickDrawingVertex(this.wasmScene, ray, this._editContext)
    this._hoverPoint = hit !== null
    this._hoverLock = hit === null ? null : vertexLock(this.wasmScene, hit)
  }

  onPointerMove(snap: Snap | null, ray: Ray): void {
    this.lastSnap = null
    this.align.observe(snap)
    if (this.stage.kind === 'idle') {
      this._hover(ray)
      this.hoverSolid = grabSolid(this.wasmScene, snap)?.kind ?? null
      return
    }
    if (snap === null) return
    if (this.stage.kind === 'solid') {
      const cursor: [number, number, number] = [snap.x, snap.y, snap.z]
      this._updateSolidGhost(cursor)
      this._reportMeasurement(this.stage.grab.base, cursor)
      return
    }
    const at = this._aligned(snap)
    const cursor: [number, number, number] = [at.x, at.y, at.z]
    this._updateGhost(cursor)
    this._reportMeasurement(this.stage.base, cursor)
  }

  /** `snap`, or the point lined up with another corner that replaces it. */
  private _aligned(snap: Snap): Snap {
    const out = this.align.resolve(this.wasmScene, snap, null) ?? snap
    this.lastSnap = out === snap ? null : out
    return out
  }

  onPointerDown(snap: Snap | null, ray: Ray): void {
    if (this.stage.kind === 'idle') {
      const hit = pickDrawingVertex(this.wasmScene, ray, this._editContext)
      if (hit !== null) {
        const locked = vertexLock(this.wasmScene, hit)
        if (locked !== null) {
          this.onToast(locked.message, locked.code)
          return
        }
        const grab = grabVertex(this.wasmScene, hit)
        if (grab === null) return
        this.stage = { kind: 'base', ...grab }
        this.align.begin(this.wasmScene, grab)
        this._updateGhost(grab.base)
        return
      }
      // No drawing vertex: a corner or edge of the solid under the click.
      const solid = grabSolid(this.wasmScene, snap)
      if (solid === null) return // miss — stay idle
      this.hoverSolid = null
      this.lockAxis = null
      this.stage = { kind: 'solid', grab: solid, blocked: null }
      return
    }

    if (this.stage.kind === 'solid') {
      if (snap === null) return
      this._commitSolid([snap.x, snap.y, snap.z])
      return
    }

    if (this.stage.kind === 'base') {
      if (snap === null) return
      snap = this._aligned(snap)
      let dest: [number, number, number] = [snap.x, snap.y, snap.z]
      const grab = this.stage
      const { base } = grab

      // A free pick lands at the DISPLAYED drag distance along the drag
      // direction (there is no typed path here; this is what typing that
      // distance along the drag would mean). A hard snap keeps its point.
      if (isFreePick(snap, base)) {
        const dx = dest[0] - base[0], dy = dest[1] - base[1], dz = dest[2] - base[2]
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
        const shown = displayedLength(len)
        if (len >= VERTEX_EPSILON && shown > 0) {
          dest = [base[0] + (dx / len) * shown, base[1] + (dy / len) * shown, base[2] + (dz / len) * shown]
        }
      }

      if (sameVertex(base, dest)) {
        // No movement — treat as a cancel, not a zero-length commit.
        this._resetToIdle()
        return
      }

      try {
        if (this._movesFreely(grab)) commitCornerMove(this.wasmScene, grab, dest)
        else commitVertexMove(this.wasmScene, grab, dest)
      } catch (err) {
        // The kernel refused the move (DegenerateSegment, or a solid's own
        // edge — DraftBoundaryEdgeTouched at draft end) and the draft was
        // cancelled, leaving the document untouched — toast and reset, do
        // NOT fire onCommit (nothing changed; a refresh would falsely dirty
        // the doc).
        const code = parseKernelErrorCode(err)
        const rawMsg = err instanceof Error ? err.message : String(err)
        this.onToast(kernelErrorMessage(code ?? 'Unknown', rawMsg), code ?? undefined)
        this._resetToIdle()
        return
      }
      this._resetToIdle()
      this.onCommit()
    }
  }

  onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      if (this.stage.kind === 'idle') this.align.forget()
      this.cancel()
      return
    }
    if (this.stage.kind === 'solid' && ev.key.startsWith('Arrow')) {
      const requested = arrowToAxis(ev.key)
      // ArrowDown, or the same arrow again, clears the lock.
      this.lockAxis = requested === null || requested === this.lockAxis ? null : requested
    }
  }

  /** A solid drag takes the arrow keys for its axis lock (Tool.capturesKey);
   *  everything else stays the app's. */
  capturesKey(key: string): boolean {
    return this.stage.kind === 'solid' && key.startsWith('Arrow')
  }

  cancel(): void {
    this._resetToIdle()
  }

  /** A picked-up point is a gesture: Escape drops it before it leaves an
   *  editing context. */
  hasArmedGesture(): boolean {
    return this.stage.kind !== 'idle'
  }

  setEditContext(ctx: EditContext): void {
    if (editContextEq(ctx, this._editContext)) return
    this._editContext = ctx
    this.cancel()
  }

  /** Undo and redo may move or remove the picked point. */
  onHistoryChanged(): void {
    this.cancel()
  }

  onDocumentReset(): void {
    this.cancel()
  }

  // ── Private helpers ─────────────────────────────────────────────────────

  private _resetToIdle(): void {
    this.stage = { kind: 'idle' }
    this.align.end()
    this.lastSnap = null
    this.lockAxis = null
    this._clearGhost()
    this.onMeasurementCb('')
  }

  /** Commit the solid drag at `dest`, unless the kernel refuses it there: a
   *  blocked destination is shown red before the click and the click is not
   *  taken (the drag stays live). */
  private _commitSolid(dest: [number, number, number]): void {
    if (this.stage.kind !== 'solid') return
    const { grab } = this.stage
    if (sameVertex(grab.base, dest)) {
      // A click without a drag is a cancel, not a zero-length move.
      this._resetToIdle()
      return
    }
    // Judge the destination the click lands on (it may differ from the last
    // hover); a refused one stays red and the drag goes on.
    this._updateSolidGhost(dest)
    if (this.stage.blocked !== null) return
    try {
      commitSolidMove(this.wasmScene, grab, dest)
    } catch (err) {
      // The preview accepted this destination, so the kernel agreeing is the
      // norm; should it not, say why and leave the document as it was.
      const code = parseKernelErrorCode(err)
      const rawMsg = err instanceof Error ? err.message : String(err)
      this.onToast(kernelErrorMessage(code ?? 'Unknown', rawMsg), code ?? undefined)
      this._resetToIdle()
      return
    }
    this._resetToIdle()
    this.onCommit()
  }

  /** Rebuild the solid ghost for `cursor` from the kernel's dry run; on a
   *  refusal the last valid ghost turns red and a red line runs to the
   *  cursor. */
  private _updateSolidGhost(cursor: [number, number, number]): void {
    if (this.stage.kind !== 'solid') return
    const { grab } = this.stage
    const verdict = previewSolidMove(this.wasmScene, grab, cursor)
    this.stage.blocked = verdict.blocked
    this._clearBlockedRay()
    if (verdict.ghost !== null) {
      this._clearGhost()
      this.preview.add(verdict.ghost)
      this.ghost = verdict.ghost
      return
    }
    if (this.ghost !== null) tintBlocked(this.ghost)
    this.blockedRay = blockedLine(grab.base, cursor)
    this.preview.add(this.blockedRay)
  }

  private _reportMeasurement(base: [number, number, number], cursor: [number, number, number]): void {
    const dist = Math.hypot(cursor[0] - base[0], cursor[1] - base[1], cursor[2] - base[2])
    this.onMeasurementCb(formatLength(dist))
  }

  /** Rebuild the incident-edge ghost at `cursor` (vertexDrag.ts). */
  private _updateGhost(cursor: [number, number, number]): void {
    this._clearGhost()
    if (this.stage.kind !== 'base') return
    const line = buildVertexGhost(this.stage, cursor)
    this.preview.add(line)
    this.ghost = line
  }

  private _clearGhost(): void {
    this._clearBlockedRay()
    if (this.ghost === null) return
    if (this.ghost instanceof THREE.LineSegments) {
      disposeVertexGhost(this.ghost)
    } else {
      disposeObject(this.ghost)
    }
    this.ghost = null
  }

  private _clearBlockedRay(): void {
    if (this.blockedRay === null) return
    disposeVertexGhost(this.blockedRay)
    this.blockedRay = null
  }
}

/** Free a ghost group's geometry and materials and take it out of the scene. */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      o.geometry.dispose()
      const m = o.material as THREE.Material | THREE.Material[]
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
  root.parent?.remove(root)
}
