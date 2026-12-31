/**
 * `touchingEdgeRefs` (the double-click on a line) against the REAL compiled
 * wasm kernel: how it splits crossing lines, lists planes and keys curves is
 * the kernel's, so a hand-written listing would prove little.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import {
  ctxOfPlane, draftRef, geometryOf, invalidatePlaneUnits, readPlaneUnits, touchingEdgeRefs,
  type OutlinerScene,
} from './planeUnits'
import type { NodeRef } from '../panels/nodeModel'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  await init({ module_or_path: await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm')) })
})

type P = [number, number, number]
const os = (scene: Scene): OutlinerScene => scene as unknown as OutlinerScene
const GROUND = ctxOfPlane([0, 0, 0], [0, 0, 1])!
const FRONT = ctxOfPlane([0, 0, 0], [0, 1, 0])!
const TOP = ctxOfPlane([0, 0, 1], [0, 0, 1])!

function draw(scene: Scene, ctx: string, points: P[]): void {
  const d = scene.draft_begin_ctx(ctx, 'Line')
  for (let i = 0; i + 1 < points.length; i++) scene.draft_add_segment(d, ...points[i], ...points[i + 1]).free()
  scene.draft_end(d)
  invalidatePlaneUnits()
}

const name = (a: ArrayLike<number>, b: ArrayLike<number>): string => {
  const p = (v: ArrayLike<number>) => [v[0], v[1], v[2]].map((x) => Math.round(x * 1e4) / 1e4 + 0).join(',')
  return [p(a), p(b)].sort().join(' | ')
}

function lineAt(scene: Scene, ctx: string, a: P, b: P): NodeRef {
  for (const { edge } of readPlaneUnits(os(scene), ctx)!.edgeByKey.values()) {
    if (name(edge.a, edge.b) === name(a, b)) return draftRef('draft-edge', ctx, edge.key)
  }
  throw new Error('no such line')
}

/** The segments of `refs`, in a stable order. */
function segments(scene: Scene, refs: NodeRef[]): string[] {
  return refs.flatMap((r) => {
    const g = geometryOf(os(scene), r)
    return Array.from({ length: g.length / 6 }, (_, i) => name(g.slice(i * 6, i * 6 + 3), g.slice(i * 6 + 3, i * 6 + 6)))
  }).sort()
}

describe('touchingEdgeRefs', () => {
  it('takes the direct neighbors at both ends and no line beyond them', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[0, 0, 0], [1, 0, 0], [1, 1, 0], [2, 1, 0], [2, 2, 0]])
    const got = touchingEdgeRefs(os(scene), lineAt(scene, GROUND, [1, 0, 0], [1, 1, 0]))
    expect(segments(scene, got)).toEqual([name([0, 0, 0], [1, 0, 0]), name([1, 1, 0], [2, 1, 0])].sort())
  })

  it('takes every line of a crossing, which splits what crosses there', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[-1, 0, 0], [1, 0, 0]])
    draw(scene, GROUND, [[0, -1, 0], [0, 1, 0]])
    const got = touchingEdgeRefs(os(scene), lineAt(scene, GROUND, [-1, 0, 0], [0, 0, 0]))
    expect(got).toHaveLength(3)
  })

  it('finds a line drawn on another plane from the same corner', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[0, 0, 0], [1, 0, 0], [1, 1, 0]])
    draw(scene, FRONT, [[0, 0, 0], [0, 0, 1], [1, 0, 1]])
    const got = touchingEdgeRefs(os(scene), lineAt(scene, GROUND, [0, 0, 0], [1, 0, 0]))
    expect(segments(scene, got)).toEqual([name([1, 0, 0], [1, 1, 0]), name([0, 0, 0], [0, 0, 1])].sort())
  })

  it('finds nothing at the ends of a line that stands alone', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[0, 0, 0], [1, 0, 0]])
    draw(scene, GROUND, [[5, 0, 0], [6, 0, 0]])
    expect(touchingEdgeRefs(os(scene), lineAt(scene, GROUND, [0, 0, 0], [1, 0, 0]))).toEqual([])
  })

  it('finds the neighbors of a line drawn on a solid', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0], [0, 0, 0]])
    const sketch = scene.sketch_ids()[0]
    scene.extrude_region(sketch, scene.sketch_regions(sketch)[0], 1)
    draw(scene, TOP, [[1, 1, 1], [2, 1, 1], [2, 2, 1], [3, 2, 1]])
    const got = touchingEdgeRefs(os(scene), lineAt(scene, TOP, [1, 1, 1], [2, 1, 1]))
    expect(segments(scene, got)).toEqual([name([2, 1, 1], [2, 2, 1])])
  })

  it('is empty for a shape and for a stale ref', () => {
    const scene = new Scene()
    draw(scene, GROUND, [[0, 0, 0], [1, 0, 0], [1, 1, 0]])
    const unit = readPlaneUnits(os(scene), GROUND)!.units[0]
    expect(touchingEdgeRefs(os(scene), draftRef('draft-island', GROUND, unit.key))).toEqual([])
    expect(touchingEdgeRefs(os(scene), draftRef('draft-edge', GROUND, 'ffffffffffffffff'))).toEqual([])
  })
})
