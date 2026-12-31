/**
 * The filled regions a selected drawn shape covers, as world triangles for the
 * selection tint (`SelectionFillLayer`). A line or a curve fills nothing.
 */
import type { NodeRef } from '../panels/treeModel'
import { readPlaneUnits, isDraftRef, unitOfRegion, type PlaneRegion, type PlaneUnitsScene } from '../tools/planeUnits'
import { near } from '../tools/planeUnitsCore'
import { triangulatePlanarRegion } from './faceCueGeometry'

export function draftFillTriangles(scene: PlaneUnitsScene, ref: NodeRef): Float32Array[] {
  if (!isDraftRef(ref) || (ref.kind !== 'draft-island' && ref.kind !== 'draft-region')) return []
  const pu = readPlaneUnits(scene, ref.ctx)
  if (pu === null) return []
  let regions: PlaneRegion[]
  if (ref.kind === 'draft-region') {
    const region = pu.regionByKey.get(ref.key)
    regions = region === undefined ? [] : [region]
  } else {
    const unit = pu.unitByKey.get(ref.key)
    if (unit === undefined) return []
    const ends = unit.edges.flatMap((e) => [e.a, e.b])
    // The corner test is cheap and rules out nearly every other shape's
    // region before the exact, slower question of whose it is.
    regions = pu.regions.filter((r) =>
      r.outer.some((p) => ends.some((q) => near(p, q, 1e-6))) && unitOfRegion(pu, r)?.key === unit.key)
  }
  return regions.flatMap((r) => {
    const tris = triangulatePlanarRegion(r.outer, r.holes)
    return tris === null ? [] : [new Float32Array(tris)]
  })
}
