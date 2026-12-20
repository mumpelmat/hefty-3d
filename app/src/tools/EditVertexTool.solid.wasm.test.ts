/**
 * Edit Vertex on a SOLID'S OWN corner and edge, driven through the REAL
 * compiled wasm module (the solid-corner-move one-pager): a corner lifted
 * folds the faces around it in one undo step, an edge moves both its ends,
 * and a destination that would make the solid pass through itself shows red
 * before the click and the click there is not taken (ledger
 * `solid_move_self_intersects`, prevented: `Edit Vertex:blocked`).
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import { EditVertexTool } from './EditVertexTool'
import type { Snap } from './types'
import type { Scene as WasmScene } from '../wasm/loader'
import type { Ray } from '../viewport/math'
import { cueColors } from './FollowMeTool'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

/** A 2 × 1 × 1 m box on the ground. */
function box(scene: Scene): bigint {
  const sketch = scene.begin_sketch_on_plane(0, 0, 0, 0, 0, 1)
  const pts: Array<[number, number]> = [[0, 0], [2, 0], [2, 1], [0, 1]]
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    scene.sketch_add_segment(sketch, a[0], a[1], 0, b[0], b[1], 0)
  }
  const regions = Array.from(scene.sketch_regions(sketch))
  return scene.extrude_region(sketch, regions[0], 1)
}

const bounds = (scene: Scene, id: bigint): number[] => Array.from(scene.object_bounds(id, undefined))

/** A ray straight down onto (x, y). */
const down = (x: number, y: number): Ray => ({ origin: [x, y, 5], direction: [0, 0, -1] })

/** The endpoint snap the inference engine gives on the box's corner. */
const corner = (object: bigint, x: number, y: number, z: number): Snap =>
  ({ x, y, z, kind: 'endpoint', object, elementKind: 'vertex' })

/** A free point the cursor is at. */
const at = (x: number, y: number, z: number): Snap => ({ x, y, z, kind: 'free' })

function makeTool(scene: Scene) {
  const preview = new THREE.Group()
  const onCommit = vi.fn()
  const onToast = vi.fn()
  const tool = new EditVertexTool(scene as unknown as WasmScene, preview, onCommit, onToast)
  return { tool, preview, onCommit, onToast }
}

/** The face color of the ghost now in `preview`, if any. */
function ghostColor(preview: THREE.Group): number | null {
  let c: number | null = null
  preview.traverse((o) => {
    if (c === null && o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial) {
      c = o.material.color.getHex()
    }
  })
  return c
}

describe('Edit Vertex on a solid corner', () => {
  it('offers the corner on hover and lifts it in one undo step', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onCommit, onToast, preview } = makeTool(scene)

    tool.onPointerMove(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).toMatch(/corner of the solid/)

    const steps = scene.undo_depth()
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).toMatch(/faces around it fold/)

    tool.onPointerMove(at(2, 1, 1.5), down(2, 1))
    expect(preview.children.length).toBeGreaterThan(0)

    tool.onPointerDown(at(2, 1, 1.5), down(2, 1))
    expect(onToast).not.toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(scene.undo_depth()).toBe(steps + 1)
    expect(bounds(scene, id)[5]).toBeCloseTo(1.5, 9)
    expect(scene.object_watertight(id)).toBe(true)
    // Back to idle with the ghost gone.
    expect(preview.children.length).toBe(0)

    scene.scene_undo().free()
    expect(bounds(scene, id)[5]).toBeCloseTo(1, 9)
  })

  it('shows a destination through the opposite face red and does not take the click', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onCommit, onToast, preview } = makeTool(scene)
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    // A valid destination first, so there is a ghost to turn red.
    tool.onPointerMove(at(2, 1, 1.2), down(2, 1))
    expect(ghostColor(preview)).not.toBe(cueColors().blocked)

    tool.onPointerMove(at(1, 1, -1.5), down(1, 1))
    expect(ghostColor(preview)).toBe(cueColors().blocked)
    expect(tool.statusHint()).toMatch(/pass through itself/)

    const steps = scene.undo_depth()
    tool.onPointerDown(at(1, 1, -1.5), down(1, 1))
    expect(onToast).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
    expect(scene.undo_depth()).toBe(steps)
    // The drag is still live: a valid destination then commits.
    tool.onPointerMove(at(2, 1, 1.4), down(2, 1))
    tool.onPointerDown(at(2, 1, 1.4), down(2, 1))
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(bounds(scene, id)[5]).toBeCloseTo(1.4, 9)
  })

  it('treats a click without a drag as a cancel', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onCommit } = makeTool(scene)
    const steps = scene.undo_depth()
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    expect(onCommit).not.toHaveBeenCalled()
    expect(scene.undo_depth()).toBe(steps)
  })

  it('locks the drag to an axis with the arrow keys', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool } = makeTool(scene)
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.capturesKey('ArrowUp')).toBe(true)
    tool.onKey({ key: 'ArrowUp' } as KeyboardEvent)
    expect(tool.snapConstraint()).toEqual({ anchor: [2, 1, 1], lockAxis: 2 })
    tool.onKey({ key: 'ArrowUp' } as KeyboardEvent)
    expect(tool.snapConstraint()).toEqual({ anchor: [2, 1, 1] })
    tool.cancel()
    expect(tool.capturesKey('ArrowUp')).toBe(false)
  })

  it('does not take a point that is not a corner of the solid', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool } = makeTool(scene)
    tool.onPointerDown(corner(id, 1, 0.5, 1), down(1, 0.5))
    expect(tool.snapConstraint()).toBeNull()
  })
})

describe('Edit Vertex on a solid edge', () => {
  it('moves both ends of the edge the snap lies on', () => {
    const scene = new Scene()
    const id = box(scene)
    // The inference engine's own snap on the top edge at x = 2.
    const js = scene.snap(2, 0.5, 5, 0, 0, -1, 0.05)
    expect(js).toBeDefined()
    const snap: Snap = {
      x: js!.x(), y: js!.y(), z: js!.z(), kind: js!.kind(),
      object: js!.object(), element: js!.element(), elementKind: js!.element_kind(),
    }
    js!.free()
    expect(snap.elementKind).toBe('edge')
    const { tool, onCommit } = makeTool(scene)
    tool.onPointerMove(snap, down(2, 0.5))
    expect(tool.statusHint()).toMatch(/edge of the solid/)
    tool.onPointerDown(snap, down(2, 0.5))
    const dest = at(snap.x, snap.y, snap.z + 0.5)
    tool.onPointerMove(dest, down(2, 0.5))
    tool.onPointerDown(dest, down(2, 0.5))
    expect(onCommit).toHaveBeenCalledTimes(1)
    // The raised edge tilts the top: the box is 1.5 high at x = 2 only.
    expect(bounds(scene, id)[5]).toBeCloseTo(1.5, 9)
    expect(scene.object_watertight(id)).toBe(true)
  })
})
