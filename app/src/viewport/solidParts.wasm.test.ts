/** Edges and faces of an open solid as selection entries, against the REAL
 *  kernel: which edges are one, and which facets are one wall, is its answer. */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import { solidEdgePart, solidFacePart, solidPartDeleteReason, solidPartGeometry, touchingSolidParts } from './solidParts'
import { pruneDeadSelection, type SelectionLivenessView, type SolidPartRef } from '../panels/treeModel'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  await init({ module_or_path: await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm')) })
})

type V3 = [number, number, number]

/** The prism over `points` on the ground, `height` tall. */
function prism(scene: Scene, points: [number, number][], height: number, curve = false): bigint {
  const sketch = scene.begin_ground_sketch()
  if (curve) scene.sketch_begin_curve_with(sketch, 0, 0, 0, Math.hypot(...points[0]))
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    scene.sketch_add_segment(sketch, p[0], p[1], 0, q[0], q[1], 0).free()
  })
  if (curve) scene.sketch_end_curve(sketch)
  return scene.extrude_region(sketch, scene.sketch_regions(sketch)[0], height)
}
const box = (scene: Scene): bigint => prism(scene, [[0, 0], [2, 0], [2, 3], [0, 3]], 1)
const FACETS = 24
const cylinder = (scene: Scene): bigint =>
  prism(scene, Array.from({ length: FACETS }, (_, i): [number, number] => [Math.cos((2 * Math.PI * i) / FACETS), Math.sin((2 * Math.PI * i) / FACETS)]), 1, true)

function faceUnder(scene: Scene, from: V3, dir: V3): bigint {
  const pick = scene.pick_face(...from, ...dir)!
  try {
    return pick.face()
  } finally {
    pick.free()
  }
}

/** The sharp edge whose two ends are nearest `a` and `b`. */
function edgeAt(scene: Scene, object: bigint, a: V3, b: V3): bigint {
  const near = (p: ArrayLike<number>, o: number, q: V3) => Math.hypot(p[o] - q[0], p[o + 1] - q[1], p[o + 2] - q[2]) < 1e-6
  for (const e of scene.object_sharp_edges(object)) {
    const p = scene.edge_endpoints(object, e)!
    if ((near(p, 0, a) && near(p, 3, b)) || (near(p, 0, b) && near(p, 3, a))) return e
  }
  throw new Error('no such edge')
}

const lengthOf = (segments: Float32Array[]): number =>
  segments.reduce((sum, s) => {
    for (let i = 0; i + 5 < s.length; i += 6) sum += Math.hypot(s[i + 3] - s[i], s[i + 4] - s[i + 1], s[i + 5] - s[i + 2])
    return sum
  }, 0)

const areaOf = (fills: Float32Array[]): number =>
  fills.reduce((sum, t) => {
    for (let i = 0; i + 8 < t.length; i += 9) {
      const u = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]]
      const v = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]]
      sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    }
    return sum
  }, 0)

describe('solid parts', () => {
  it('a straight edge: itself, and the four edges at its two corners', () => {
    const scene = new Scene()
    const id = box(scene)
    const part = solidEdgePart(scene, id, edgeAt(scene, id, [0, 0, 1], [2, 0, 1]))!
    expect(lengthOf(solidPartGeometry(scene, [part]).segments)).toBeCloseTo(2)
    const around = touchingSolidParts(scene, part)
    expect(around.map((p) => p.kind)).toEqual(Array(4).fill('solid-edge'))
    // Two along the top (3 m each), two down (1 m each).
    expect(lengthOf(solidPartGeometry(scene, around).segments)).toBeCloseTo(8)
  })

  it('a flat face: its triangles, and the edges around it', () => {
    const scene = new Scene()
    const id = box(scene)
    const part = solidFacePart(scene, id, faceUnder(scene, [1, 1, 5], [0, 0, -1]), [])
    expect(areaOf(solidPartGeometry(scene, [part]).triangles)).toBeCloseTo(6)
    expect(lengthOf(solidPartGeometry(scene, touchingSolidParts(scene, part)).segments)).toBeCloseTo(10)
  })

  it('a rim is one edge from any facet, and has no ends to go on from', () => {
    const scene = new Scene()
    const id = cylinder(scene)
    const parts = [...scene.object_sharp_edges(id)].map((e) => solidEdgePart(scene, id, e)!)
    expect(parts).toHaveLength(2 * FACETS)
    expect(new Set(parts.map((p) => p.id)).size).toBe(2)
    expect(touchingSolidParts(scene, parts[0])).toEqual([])
  })

  it('a curved wall is one face: whole, found again from another facet, bounded by both rims', () => {
    const scene = new Scene()
    const id = cylinder(scene)
    const a = faceUnder(scene, [5, 0.05, 0.5], [-1, 0, 0])
    const b = faceUnder(scene, [-5, 0.05, 0.5], [1, 0, 0])
    expect(a).not.toBe(b)
    const part = solidFacePart(scene, id, a, [])
    const chord = 2 * Math.sin(Math.PI / FACETS)
    expect(areaOf(solidPartGeometry(scene, [part]).triangles)).toBeCloseTo(FACETS * chord, 4)
    expect(solidFacePart(scene, id, b, [part])).toBe(part)
    expect(touchingSolidParts(scene, part)).toHaveLength(2)
    // The lid is another face, however round its rim.
    const lid = solidFacePart(scene, id, faceUnder(scene, [0, 0, 5], [0, 0, -1]), [part])
    expect(lid.id).not.toBe(part.id)
  })

  it('leaves the selection once the edge or face is gone, and survives what leaves it be', () => {
    const scene = new Scene()
    const id = box(scene)
    const edge = solidEdgePart(scene, id, edgeAt(scene, id, [0, 0, 1], [2, 0, 1]))!
    const face = solidFacePart(scene, id, faceUnder(scene, [1, 1, 5], [0, 0, -1]), [])
    const live = scene as unknown as SelectionLivenessView
    const sel: SolidPartRef[] = [edge, face]
    expect(pruneDeadSelection(live, sel)).toBe(sel)
    scene.scene_undo()
    expect(pruneDeadSelection(live, sel)).toEqual([])
    expect(solidPartGeometry(scene, sel)).toEqual({ segments: [], triangles: [] })
  })

  it('says why Delete is off', () => {
    expect(solidPartDeleteReason()).toContain("can't be deleted")
  })
})
