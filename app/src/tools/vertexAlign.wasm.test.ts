/**
 * Lining a dragged corner up with other corners (vertexAlign.ts), through
 * Move and Edit Vertex against the REAL compiled wasm kernel: the snap is the
 * bare plane point the engine gives there, and the drawing is read back.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import type { Scene as WasmScene } from '../wasm/loader'
import { EditVertexTool } from './EditVertexTool'
import { MoveTool } from './MoveTool'
import type { Snap, Tool } from './types'
import type { Ray } from '../viewport/math'
import { ctxOfPlane, invalidatePlaneUnits, readPlaneUnits } from './planeUnits'
import { alignmentPoints } from './vertexAlign'
import { grabDrawingVertex } from './vertexDrag'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  await init({ module_or_path: await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm')) })
})

type P = [number, number, number]
const ws = (scene: Scene): WasmScene => scene as unknown as WasmScene
const down = (p: P): Ray => ({ origin: [p[0], p[1], p[2] + 5], direction: [0, 0, -1] })
const at = (p: P, kind: string): Snap => ({ x: p[0], y: p[1], z: p[2], kind })
const GROUND = ctxOfPlane([0, 0, 0], [0, 0, 1])!
const RAISED = ctxOfPlane([0, 0, 1], [0, 0, 1])!

function draw(scene: Scene, ctx: string, points: P[]): void {
  const d = scene.draft_begin_ctx(ctx, 'Line')
  for (let i = 0; i + 1 < points.length; i++) scene.draft_add_segment(d, ...points[i], ...points[i + 1]).free()
  scene.draft_end(d)
  invalidatePlaneUnits()
}

/** Whether the document has a drawn point at `p`. */
function hasPoint(scene: Scene, p: P): boolean {
  for (const sketch of scene.sketch_ids()) {
    const l = scene.sketch_lines(sketch)
    for (let i = 0; i + 2 < l.length; i += 3) {
      if (Math.hypot(l[i] - p[0], l[i + 1] - p[1], l[i + 2] - p[2]) < 1e-6) return true
    }
  }
  return false
}

/** Two shapes on one plane: a corner of the first is dragged, the second's
 *  corners are at x = 5 and 7, y = 3 and 4. */
function twoShapes(): Scene {
  const scene = new Scene()
  draw(scene, GROUND, [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 0]])
  draw(scene, GROUND, [[5, 3, 0], [7, 3, 0], [7, 4, 0], [5, 4, 0], [5, 3, 0]])
  return scene
}

const tools: [string, (scene: Scene, toast: () => void) => Tool & { lastSnap: Snap | null }][] = [
  ['Move', (scene, toast) => {
    const tool = new MoveTool(ws(scene), new THREE.Group(), null, [], vi.fn(), toast)
    tool.setVertexHooks(vi.fn())
    return tool
  }],
  ['Edit Vertex', (scene, toast) => new EditVertexTool(ws(scene), new THREE.Group(), vi.fn(), toast)],
]

describe.each(tools)('%s: a dragged corner', (_, make) => {
  function drag(scene: Scene, from: P, to: Snap) {
    const toast = vi.fn()
    const tool = make(scene, toast)
    tool.onPointerDown(at(from, 'endpoint'), down(from))
    tool.onPointerMove(to, down([to.x, to.y, to.z]))
    const cue = tool.lastSnap
    tool.onPointerDown(to, down([to.x, to.y, to.z]))
    expect(toast).not.toHaveBeenCalled()
    invalidatePlaneUnits()
    return cue
  }

  it('lines up level with a corner of another shape', () => {
    const scene = twoShapes()
    // A hair off y = 3, far from every line of either shape.
    const cue = drag(scene, [2, 2, 0], at([3.3, 3.01, 0], 'plane'))
    expect(cue?.kind).toBe('from-point')
    expect(hasPoint(scene, [3.3, 3, 0])).toBe(true)
  })

  it('takes the crossing of two such lines exactly', () => {
    const scene = twoShapes()
    drag(scene, [2, 2, 0], at([5.01, 1.99, 0], 'plane')) // under x = 5, level with its own neighbor
    expect(hasPoint(scene, [5, 2, 0])).toBe(true)
  })

  it('lands on the corner itself when the engine snaps to it', () => {
    const scene = twoShapes()
    const cue = drag(scene, [2, 2, 0], at([5, 3, 0], 'endpoint'))
    expect(cue).toBeNull()
    expect(hasPoint(scene, [5, 3, 0])).toBe(true)
    expect(hasPoint(scene, [2, 2, 0])).toBe(false)
  })

  it('stays free away from every line-up', () => {
    const scene = twoShapes()
    expect(drag(scene, [2, 2, 0], at([3.3, 3.4, 0], 'plane'))).toBeNull()
  })

  it('joins a corner drawn on another plane', () => {
    const scene = twoShapes()
    draw(scene, RAISED, [[3, 3, 1], [4, 3, 1], [4, 4, 1]])
    drag(scene, [2, 2, 0], at([3, 3, 1], 'endpoint'))
    expect(hasPoint(scene, [2, 2, 0])).toBe(false)
    // Both far ends of the moved lines still stand, now joined at the corner.
    expect(hasPoint(scene, [2, 0, 0])).toBe(true)
    expect(hasPoint(scene, [0, 2, 0])).toBe(true)
  })

  it('welds with the neighbor it is dragged onto', () => {
    const scene = twoShapes()
    drag(scene, [2, 2, 0], at([2, 0, 0], 'endpoint'))
    expect(hasPoint(scene, [2, 2, 0])).toBe(false)
  })
})

describe('alignmentPoints', () => {
  it('leaves out the facets inside a circle and the grabbed corner, nearest first', () => {
    const scene = twoShapes()
    const d = scene.draft_begin_ctx(GROUND, 'Circle')
    scene.draft_begin_curve_with(d, [20, 20, 0], 1)
    const n = 24
    const q = (i: number): P => [20 + Math.cos((2 * Math.PI * i) / n), 20 + Math.sin((2 * Math.PI * i) / n), 0]
    for (let i = 0; i < n; i++) scene.draft_add_segment(d, ...q(i), ...q((i + 1) % n)).free()
    scene.draft_end_curve(d)
    scene.draft_end(d)
    invalidatePlaneUnits()
    expect(readPlaneUnits(ws(scene) as never, GROUND)!.edgeByKey.size).toBe(8 + n)
    const grab = grabDrawingVertex(ws(scene), down([2, 2, 0]), { kind: 'top' })!
    const points = alignmentPoints(ws(scene), grab)
    expect(points).toHaveLength(7)
    expect(points).not.toContainEqual([2, 2, 0])
    expect(points[6]).toEqual([7, 4, 0])
  })
})
