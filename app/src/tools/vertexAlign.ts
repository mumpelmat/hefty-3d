/**
 * Alignment for a dragged corner: while one point of a drawing is moved, the
 * other corners drawn on its plane say where things line up, the way they do
 * for a shape being drawn (`referenceLines.ts`). The point snaps level with
 * them along the plane's two directions, and to where two such lines cross.
 *
 * A real point or an edge under the cursor still wins, and the corner's own
 * start offers nothing: the engine shows the axis lines through it already.
 * Points the cursor rested on count too, as they do for the drawing tools.
 */

import type { Scene as WasmScene } from '../wasm/loader'
import { drawPlaneThrough, type DrawPlane } from './drawPlane'
import { readPlaneUnits, type PlaneUnitsScene } from './planeUnits'
import { MAX_OWNER_POINTS, ReferenceLines, drawingFrame } from './referenceLines'
import type { Snap } from './types'
import { sameVertex, type Vec3, type VertexGrab } from './vertexDrag'

/**
 * The corners drawn on `grab`'s plane that a drag can line up with, nearest
 * the grabbed one first, at most `MAX_OWNER_POINTS`. The facet corners inside
 * a circle or an arc are no corners a person drew, so only its ends count.
 */
export function alignmentPoints(scene: WasmScene, grab: VertexGrab): Vec3[] {
  const pu = readPlaneUnits(scene as unknown as PlaneUnitsScene, grab.ctx)
  if (pu === null) return []
  /** How many edges meet at a point, and whether all of them are facets of a
   *  circle or an arc. */
  const at = new Map<string, { p: Vec3; edges: number; round: boolean }>()
  for (const { edge } of pu.edgeByKey.values()) {
    const run = pu.runOfEdge.get(edge.key)
    const round = run !== undefined && run.kind === 'circle' && run.edges.length > 1
    for (const q of [edge.a, edge.b]) {
      const p: Vec3 = [q[0], q[1], q[2]]
      const key = p.map((v) => Math.round(v * 1e6)).join(',')
      const seen = at.get(key)
      if (seen === undefined) at.set(key, { p, edges: 1, round })
      else {
        seen.edges += 1
        seen.round = seen.round && round
      }
    }
  }
  const dist = (p: Vec3): number => Math.hypot(p[0] - grab.base[0], p[1] - grab.base[1], p[2] - grab.base[2])
  return [...at.values()]
    .filter((v) => !(v.round && v.edges > 1) && !sameVertex(v.p, grab.base))
    .map((v) => v.p)
    .sort((a, b) => dist(a) - dist(b))
    .slice(0, MAX_OWNER_POINTS)
}

/** One tool's alignment state: the points of the drag under way, the points
 *  the cursor rested on, and the live pixel scale. */
export class VertexAlign {
  private readonly refs = new ReferenceLines()
  private drag: { plane: DrawPlane; base: Vec3; points: Vec3[] } | null = null

  /** Live pixel-scale feed (`Tool.updateDiskScale`). */
  updateScale(...args: Parameters<ReferenceLines['updateScale']>): void {
    this.refs.updateScale(...args)
  }

  /** Every pointer move, with the engine's snap: finds the points rested on. */
  observe(snap: Snap | null): void {
    this.refs.observeHover(snap)
  }

  /** The tool became active, or Escape was pressed with nothing under way. */
  forget(): void {
    this.refs.clearRing()
  }

  /** A corner was picked up. */
  begin(scene: WasmScene, grab: VertexGrab): void {
    const plane = drawPlaneThrough(grab.base, grab.plane.normal)
    this.drag = plane === null ? null : { plane, base: grab.base, points: alignmentPoints(scene, grab) }
  }

  end(): void {
    this.drag = null
  }

  /**
   * The snap the drag uses at `snap`: a point lined up with another corner,
   * or `snap` itself when the engine's answer stands. `lockDir` is the axis
   * the drag is locked to, if any; a lock that leaves the plane has nothing
   * on it to line up with.
   */
  resolve(scene: WasmScene, snap: Snap | null, lockDir: Vec3 | null): Snap | null {
    if (this.drag === null || snap === null) return snap
    const { plane, base, points } = this.drag
    if (lockDir !== null) {
      const n = plane.normal
      if (Math.abs(lockDir[0] * n[0] + lockDir[1] * n[1] + lockDir[2] * n[2]) > 1e-9) return snap
    }
    const hit = this.refs.resolve({
      snap, cursor: [snap.x, snap.y, snap.z], plane, anchor: base, lockDir,
      frame: () => drawingFrame(scene), gesture: points,
    })
    return hit?.snap ?? snap
  }
}
