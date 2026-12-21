/**
 * sectionManager — the viewport's mirror of the document's section planes
 * (docs/dev/design/section-planes.md). The kernel owns them as model data
 * (undoable, saved); this module holds the copy the renderer and the
 * Section Plane tool read, and which plane is current. Any number of
 * planes may exist and cut at once; placing one adds it.
 *
 * This module is pure data/logic — no three.js, no DOM, fully testable in
 * Node/vitest. `SceneRenderer` (rendering) and `SectionPlaneTool` (gesture)
 * both consume `SectionPlane` records but own no section state themselves.
 */

/** A single non-destructive clipping plane. `origin` is any point ON the
 * plane (world meters); `normal` is unit and points toward the near/outer
 * side the clip REMOVES (the face's outward normal — the side you clicked),
 * so geometry on the `+normal` side is cut away and the `-normal` interior
 * side is kept while `active` (DESIGN §2/§3; the clip plane the renderer
 * builds negates this normal — see `SceneRenderer.setSectionPlane`).
 * `active` toggles whether the plane currently clips — SketchUp's "Active
 * Cut" — independent of whether the section exists at all (a `null`
 * SectionManager.current means no section is placed). */
export interface SectionPlane {
  origin: [number, number, number]
  normal: [number, number, number]
  active: boolean
  /** The kernel's id for the plane; absent on one just placed here, until
   *  the kernel's list comes back. */
  id?: number
  /** The plane's name in the document. */
  name?: string
}

/** What a person did to the section planes, as the viewport reports it to
 *  the app (which writes it to the kernel). `select` changes which plane
 *  the tool edits and nothing in the document. */
export type SectionChange =
  | { kind: 'place'; plane: SectionPlane }
  | { kind: 'update'; plane: SectionPlane }
  | { kind: 'active'; plane: SectionPlane }
  | { kind: 'delete'; plane: SectionPlane }
  | { kind: 'select'; plane: SectionPlane | null }

/** Normalize a 3-vector; degenerate (near-zero) input falls back to +Z
 * (the ground-plane default DESIGN §1 specifies for an empty-ground click). */
function normalize3(v: readonly [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len < 1e-9) return [0, 0, 1]
  return [v[0] / len, v[1] / len, v[2] / len]
}

/** Build a freshly PLACED section: active by construction (DESIGN §1 — "On
 * placement the section becomes the active section"). */
export function createSectionPlane(
  origin: readonly [number, number, number],
  normal: readonly [number, number, number],
): SectionPlane {
  return { origin: [...origin], normal: normalize3(normal), active: true }
}

/** A copy of `plane` with `origin` moved `distance` meters along its own
 * normal (signed — negative sweeps backward). Pure translation; `normal`
 * and `active` are unchanged. */
export function offsetSectionPlane(plane: SectionPlane, distance: number): SectionPlane {
  const [nx, ny, nz] = plane.normal
  return {
    ...plane,
    origin: [
      plane.origin[0] + nx * distance,
      plane.origin[1] + ny * distance,
      plane.origin[2] + nz * distance,
    ],
  }
}

/** A copy of `plane` with `active` flipped (SketchUp's "Active Cut" toggle —
 * DESIGN §1). `origin`/`normal` are unchanged. */
export function toggleSectionPlaneActive(plane: SectionPlane): SectionPlane {
  return { ...plane, active: !plane.active }
}

/**
 * A copy of `plane` with `origin` scaled by `factor` about the WORLD ORIGIN
 * — the same pivot and factor `rescale_document(factor)` scales the whole
 * model by (tool-parity design §3, Tape Measure "resize the model?", see
 * `scaleCameraAboutOrigin` in `math.ts`). A section plane is session-only
 * app state (this module's own doc comment) — the kernel rescale never
 * touches it, so without this the plane stays at its pre-rescale
 * coordinates and an active cut lands at the wrong position in the
 * now-rescaled model.
 *
 * `normal` is a DIRECTION, not a position — unit length and independent of
 * where the plane sits in space — so it is unaffected by a scale about the
 * origin and is left unchanged, as is `active`. Applied regardless of
 * `active`: the origin is a spatial fact about the model even while the cut
 * is toggled off, and must stay correct for whenever it's toggled back on.
 */
export function rescaleSectionPlane(plane: SectionPlane, factor: number): SectionPlane {
  return {
    ...plane,
    origin: [plane.origin[0] * factor, plane.origin[1] * factor, plane.origin[2] * factor],
  }
}

/**
 * The viewport's mirror of the document's section planes
 * (docs/dev/design/section-planes.md): every plane, any number of them
 * active at once, and the CURRENT one, which the Section Plane tool edits
 * (sweep, toggle, delete). The kernel owns the planes; the app writes each
 * committed change there and gives the list back through `setAll`. A plane
 * placed here has no `id` until the kernel's list comes back.
 */
export class SectionManager {
  private planes: SectionPlane[] = []
  private index: number | null = null

  /** The current section (the one the tool edits), or null. */
  get current(): SectionPlane | null {
    return this.index === null ? null : (this.planes[this.index] ?? null)
  }

  /** Every plane, in the kernel's order. */
  get all(): readonly SectionPlane[] {
    return this.planes
  }

  /** Every plane but the current one. */
  others(): SectionPlane[] {
    return this.planes.filter((_, i) => i !== this.index)
  }

  /** Replace the whole list (the kernel's) and make the plane with
   *  `currentId` current. Without one, the current plane stays current by
   *  id while it is still there; else the first active plane, else the
   *  first plane, becomes current (a loaded document's cut is the one the
   *  tool and View ▸ Section Cut act on). */
  setAll(planes: readonly SectionPlane[], currentId: number | null): void {
    const keep = currentId ?? this.current?.id ?? null
    this.planes = planes.map((p) => ({ ...p, origin: [...p.origin], normal: [...p.normal] }))
    let i = keep === null ? -1 : this.planes.findIndex((p) => p.id === keep)
    if (i < 0) i = this.planes.findIndex((p) => p.active)
    if (i < 0 && this.planes.length > 0) i = 0
    this.index = i >= 0 ? i : null
  }

  /** Make `plane` (one of `others()`, by its place there) current. */
  selectOther(otherIndex: number): SectionPlane | null {
    const indices = this.planes.map((_, i) => i).filter((i) => i !== this.index)
    const i = indices[otherIndex]
    if (i === undefined) return null
    this.index = i
    return this.current
  }

  /** Place a new section beside the others and make it current. Returns
   * the new plane. */
  place(origin: readonly [number, number, number], normal: readonly [number, number, number]): SectionPlane {
    const plane = createSectionPlane(origin, normal)
    this.planes.push(plane)
    this.index = this.planes.length - 1
    return plane
  }

  /** Set the current plane to `plane` outright (keeping its id) and return
   * it — used to commit a drag-offset gesture whose intermediate frames
   * were only previewed (see `SectionPlaneTool`). Without a current plane
   * it is added as a new one. */
  setPlane(plane: SectionPlane): SectionPlane {
    if (this.index === null) {
      this.planes.push(plane)
      this.index = this.planes.length - 1
    } else {
      const id = this.planes[this.index].id
      const name = this.planes[this.index].name
      this.planes[this.index] = { ...plane, ...(id !== undefined ? { id } : {}), ...(name !== undefined ? { name } : {}) }
    }
    return this.current!
  }

  /** Offset the current plane by `distance` meters along its normal.
   * Returns the new plane, or null if no section is current. */
  offset(distance: number): SectionPlane | null {
    if (this.index === null) return null
    this.planes[this.index] = offsetSectionPlane(this.planes[this.index], distance)
    return this.current
  }

  /** Toggle the current plane's active flag. Returns the new plane, or null
   * if no section is current. */
  toggleActive(): SectionPlane | null {
    if (this.index === null) return null
    this.planes[this.index] = toggleSectionPlaneActive(this.planes[this.index])
    return this.current
  }

  /** Remove the current section; no plane is current afterwards. Returns
   *  the removed plane, or null. */
  delete(): SectionPlane | null {
    if (this.index === null) return null
    const [gone] = this.planes.splice(this.index, 1)
    this.index = null
    return gone ?? null
  }

  /** Forget every plane (a new document). */
  clear(): void {
    this.planes = []
    this.index = null
  }
}
