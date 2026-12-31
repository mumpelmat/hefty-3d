/**
 * Edges and faces of the solid that is open for editing, as selection entries
 * (`SolidPartRef`): what a click names, what a double-click takes with it,
 * and the lines and triangles that show them selected.
 *
 * A part is what a person sees, not a mesh piece: the rim of a cylinder is
 * one edge however many facets it has, and its wall is one face. An edge is
 * named by the smallest handle in its logical edge, so every facet of a rim
 * names the same entry. A curved wall is named by the facet first clicked;
 * `solidFacePart` finds the entry again from any other facet.
 *
 * World Objects are identity-placed, so what the kernel answers in the
 * Object's own frame is world geometry already.
 */
import type { SolidPartRef } from '../panels/treeModel'
import { friendlyErrorText } from '../kernelErrors'

/** Ends this close (meters) are one corner. */
const TOUCH_EPSILON = 1e-6

type V3 = [number, number, number]

export interface SolidPartScene {
  logical_edge(object: bigint, edge: bigint, propagate: boolean): { edges(): BigUint64Array; segments(): Float32Array; free(): void }
  object_sharp_edges(object: bigint): BigUint64Array
  edge_endpoints(object: bigint, edge: bigint): Float64Array | undefined
  edge_faces(object: bigint, edge: bigint): BigUint64Array
  face_mesh_range(object: bigint, face: bigint): Uint32Array | undefined
  object_mesh(object: bigint): { positions(): Float32Array; indices(): Uint32Array; soft_edge_positions(): Float32Array; free(): void }
}

/** Over this many triangles a curved wall is not gathered: its one facet is. */
export const WALL_MAX_TRIANGLES = 200_000

function logicalEdge(scene: SolidPartScene, object: bigint, edge: bigint): { edges: bigint[]; segments: Float32Array } | null {
  try {
    const chain = scene.logical_edge(object, edge, false)
    try {
      const edges = [...chain.edges()]
      return edges.length === 0 ? null : { edges, segments: chain.segments() }
    } finally {
      chain.free()
    }
  } catch {
    return null
  }
}

/** The edge entry holding kernel edge `edge`; null where it bends nowhere
 *  (a line drawn on a face, a seam inside a curved wall). */
export function solidEdgePart(scene: SolidPartScene, object: bigint, edge: bigint): SolidPartRef | null {
  const chain = logicalEdge(scene, object, edge)
  if (chain === null) return null
  return { kind: 'solid-edge', object, id: chain.edges.reduce((a, b) => (b < a ? b : a)) }
}

interface FaceRegion {
  triangles: Float32Array
  /** Whether a face whose mesh starts at `vertex` belongs to the region. */
  holds(vertex: number): boolean
}

const cornerKey = (p: Float32Array, i: number): string => `${p[i * 3]},${p[i * 3 + 1]},${p[i * 3 + 2]}`

/** The triangles of `face`, with every facet of the curved wall it is part
 *  of: joined across the seams the mesh itself calls soft. */
function faceRegion(scene: SolidPartScene, object: bigint, face: bigint): FaceRegion | null {
  let positions: Float32Array
  let indices: Uint32Array
  let softEnds: Float32Array
  let range: Uint32Array | undefined
  try {
    range = scene.face_mesh_range(object, face)
    if (range === undefined) return null
    const mesh = scene.object_mesh(object)
    try {
      positions = mesh.positions()
      indices = mesh.indices()
      softEnds = mesh.soft_edge_positions()
    } finally {
      mesh.free()
    }
  } catch {
    return null
  }
  const [base, count] = range
  const triangles = indices.length / 3
  const taken: number[] = []
  const vertices = new Set<number>()
  const take = (t: number): void => {
    taken.push(t)
    for (let k = 0; k < 3; k++) vertices.add(indices[t * 3 + k])
  }
  const seen = new Uint8Array(triangles)
  for (let t = 0; t < triangles; t++) {
    const v = indices[t * 3]
    if (v >= base && v < base + count) {
      seen[t] = 1
      take(t)
    }
  }
  if (taken.length === 0) return null
  if (softEnds.length > 0 && triangles <= WALL_MAX_TRIANGLES) {
    const soft = new Set<string>()
    const pair = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`)
    for (let i = 0; i + 1 < softEnds.length / 3; i += 2) soft.add(pair(cornerKey(softEnds, i), cornerKey(softEnds, i + 1)))
    // Every triangle side that either lies inside one face (its two triangles
    // share the vertices) or on a soft seam (they share the positions).
    const sides = (t: number): string[] => {
      const out: string[] = []
      for (let k = 0; k < 3; k++) {
        const a = indices[t * 3 + k]
        const b = indices[t * 3 + ((k + 1) % 3)]
        const at = pair(cornerKey(positions, a), cornerKey(positions, b))
        out.push(soft.has(at) ? at : a < b ? `${a}/${b}` : `${b}/${a}`)
      }
      return out
    }
    const across = new Map<string, number[]>()
    for (let t = 0; t < triangles; t++) {
      for (const s of sides(t)) {
        const list = across.get(s)
        if (list === undefined) across.set(s, [t])
        else list.push(t)
      }
    }
    for (let i = 0; i < taken.length; i++) {
      for (const s of sides(taken[i])) {
        for (const t of across.get(s) ?? []) {
          if (seen[t] === 1) continue
          seen[t] = 1
          take(t)
        }
      }
    }
  }
  const out = new Float32Array(taken.length * 9)
  taken.forEach((t, i) => {
    for (let k = 0; k < 3; k++) out.set(positions.subarray(indices[t * 3 + k] * 3, indices[t * 3 + k] * 3 + 3), i * 9 + k * 3)
  })
  return { triangles: out, holds: (v) => vertices.has(v) }
}

/** The first mesh vertex a face owns, or -1. */
function firstVertex(scene: SolidPartScene, object: bigint, face: bigint): number {
  return scene.face_mesh_range(object, face)?.[0] ?? -1
}

/** The face entry holding kernel face `face`: the one in `selected` already
 *  standing for the same curved wall, else a new one. */
export function solidFacePart(
  scene: SolidPartScene, object: bigint, face: bigint, selected: readonly SolidPartRef[],
): SolidPartRef {
  const others = selected.filter((s) => s.kind === 'solid-face' && s.object === object && s.id !== face)
  if (others.length > 0) {
    const region = faceRegion(scene, object, face)
    const same = region === null ? undefined : others.find((s) => region.holds(firstVertex(scene, object, s.id)))
    if (same !== undefined) return same
  }
  return { kind: 'solid-face', object, id: face }
}

const touches = (a: V3, b: V3): boolean => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= TOUCH_EPSILON

/** The two ends of an edge entry's chain, or none for a closed rim: the
 *  points only one of its segments reaches. */
function chainEnds(scene: SolidPartScene, object: bigint, edges: readonly bigint[]): V3[] {
  const points = edges.flatMap((e): V3[] => {
    const p = scene.edge_endpoints(object, e)
    return p === undefined ? [] : [[p[0], p[1], p[2]], [p[3], p[4], p[5]]]
  })
  return points.filter((p) => points.filter((q) => touches(p, q)).length === 1)
}

/** The other sharp edges `keep` accepts, one entry per logical edge. */
function edgeParts(scene: SolidPartScene, object: bigint, keep: (edge: bigint) => boolean): SolidPartRef[] {
  const done = new Set<bigint>()
  const out: SolidPartRef[] = []
  for (const edge of scene.object_sharp_edges(object)) {
    if (done.has(edge) || !keep(edge)) continue
    const chain = logicalEdge(scene, object, edge)
    if (chain === null) continue
    for (const e of chain.edges) done.add(e)
    out.push({ kind: 'solid-edge', object, id: chain.edges.reduce((a, b) => (b < a ? b : a)) })
  }
  return out
}

/** What a double-click on `part` takes with it: the edges meeting an edge at
 *  its ends, or the edges around a face, its holes included. */
export function touchingSolidParts(scene: SolidPartScene, part: SolidPartRef): SolidPartRef[] {
  const { object } = part
  if (part.kind === 'solid-edge') {
    const chain = logicalEdge(scene, object, part.id)
    if (chain === null) return []
    const own = new Set(chain.edges)
    const ends = chainEnds(scene, object, chain.edges)
    if (ends.length === 0) return []
    return edgeParts(scene, object, (e) => {
      if (own.has(e)) return false
      const p = scene.edge_endpoints(object, e)
      return p !== undefined && ends.some((q) => touches(q, [p[0], p[1], p[2]]) || touches(q, [p[3], p[4], p[5]]))
    })
  }
  const region = faceRegion(scene, object, part.id)
  if (region === null) return []
  return edgeParts(scene, object, (e) => [...scene.edge_faces(object, e)].some((f) => region.holds(firstVertex(scene, object, f))))
}

/** How selected `parts` are drawn: the edges as world segment endpoints, the
 *  faces as world triangles. A part that is gone draws nothing. */
export function solidPartGeometry(
  scene: SolidPartScene, parts: readonly SolidPartRef[],
): { segments: Float32Array[]; triangles: Float32Array[] } {
  const segments: Float32Array[] = []
  const triangles: Float32Array[] = []
  for (const part of parts) {
    if (part.kind === 'solid-edge') {
      const chain = logicalEdge(scene, part.object, part.id)
      if (chain !== null) segments.push(chain.segments)
    } else {
      const region = faceRegion(scene, part.object, part.id)
      if (region !== null) triangles.push(region.triangles)
    }
  }
  return { segments, triangles }
}

/** The refusal, minted in the "Code: detail" form as `lockEndOn.ts` mints
 *  its own. Never thrown: Delete is off while it holds. */
function solidPartDeleteRefusal(): Error {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- refusal code and log detail, not copy
  return new Error('SolidPartDelete: only edges or faces of a solid are selected')
}

/** Why Delete is off while only edges and faces of a solid are selected. */
export function solidPartDeleteReason(): string {
  return friendlyErrorText(solidPartDeleteRefusal())
}
