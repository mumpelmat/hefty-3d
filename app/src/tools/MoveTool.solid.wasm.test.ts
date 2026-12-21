/**
 * Move inside an object open for editing, driven through the REAL compiled
 * wasm module: a click on the object's own corner or edge reshapes it (the
 * faces around fold) instead of moving it, with Move's typed distance and
 * axis lock; a destination that would make the solid pass through itself
 * shows red before the click and the click there is not taken (ledger
 * `solid_move_self_intersects`, prevented: `Move:blocked`). Outside the
 * object, a corner click still moves the whole object.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import { MoveTool } from './MoveTool'
import type { Snap } from './types'
import type { Scene as WasmScene } from '../wasm/loader'
import type { Ray } from '../viewport/math'
import type { NodeRef } from '../panels/treeModel'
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

const top = (scene: Scene, id: bigint): number => scene.object_bounds(id, undefined)[5]
const down = (x: number, y: number): Ray => ({ origin: [x, y, 5], direction: [0, 0, -1] })
const corner = (object: bigint, x: number, y: number, z: number): Snap =>
  ({ x, y, z, kind: 'endpoint', object, elementKind: 'vertex' })
const at = (x: number, y: number, z: number): Snap => ({ x, y, z, kind: 'free' })
const key = (k: string): KeyboardEvent =>
  ({ key: k, repeat: false, preventDefault: () => { /* no-op */ } }) as unknown as KeyboardEvent

function makeTool(scene: Scene, acquired: NodeRef[] | null = null) {
  const preview = new THREE.Group()
  const onCommit = vi.fn()
  const onToast = vi.fn()
  const onReshape = vi.fn()
  const acquire = vi.fn(() => acquired)
  const tool = new MoveTool(scene as unknown as WasmScene, preview, null, [], onCommit, onToast)
  tool.setSelectionAcquirer(acquire, () => { /* no-op */ })
  tool.setVertexHooks(onReshape)
  return { tool, preview, onCommit, onToast, onReshape, acquire }
}

function ghostColor(preview: THREE.Group): number | null {
  let c: number | null = null
  preview.traverse((o) => {
    if (c === null && o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial) {
      c = o.material.color.getHex()
    }
  })
  return c
}

describe('Move inside an object open for editing', () => {
  it('lifts a corner of the object in one undo step', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onReshape, onToast, acquire, preview } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })

    tool.onPointerMove(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).toMatch(/corner — the faces around it fold/)
    expect(tool.clickAcquire()).toBeNull()

    const steps = scene.undo_depth()
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    expect(acquire).not.toHaveBeenCalled()
    tool.onPointerMove(at(2, 1, 1.5), down(2, 1))
    expect(preview.children.length).toBeGreaterThan(0)
    tool.onPointerDown(at(2, 1, 1.5), down(2, 1))

    expect(onToast).not.toHaveBeenCalled()
    expect(onReshape).toHaveBeenCalledTimes(1)
    expect(scene.undo_depth()).toBe(steps + 1)
    expect(top(scene, id)).toBeCloseTo(1.5, 9)
    expect(scene.object_watertight(id)).toBe(true)
    expect(preview.children.length).toBe(0)
  })

  it('reshapes with the object itself selected, as double-clicking into it leaves it', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onReshape, onCommit } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })
    tool.setSelection([{ kind: 'object', id } as NodeRef])
    tool.onPointerMove(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).toMatch(/corner — the faces around it fold/)
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    tool.onPointerMove(at(2, 1, 1.5), down(2, 1))
    tool.onPointerDown(at(2, 1, 1.5), down(2, 1))
    expect(onCommit).not.toHaveBeenCalled()
    expect(onReshape).toHaveBeenCalledTimes(1)
    const b = scene.object_bounds(id, undefined)
    expect([b[0], b[2], b[5]]).toEqual([0, 0, 1.5])
  })

  it('takes a typed distance along the locked axis', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onReshape } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    tool.onKey(key('ArrowUp'))
    tool.onPointerMove(at(2, 1, 1.2), down(2, 1))
    for (const k of ['0', '.', '2', '5']) tool.onKey(key(k))
    tool.onKey(key('Enter'))
    expect(onReshape).toHaveBeenCalledTimes(1)
    expect(top(scene, id)).toBeCloseTo(1.25, 9)
  })

  it('shows a destination through the opposite face red and does not take the click', () => {
    const scene = new Scene()
    const id = box(scene)
    const { tool, onReshape, onToast, preview } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    tool.onPointerMove(at(2, 1, 1.2), down(2, 1))
    tool.onPointerMove(at(1, 1, -1.5), down(1, 1))
    expect(ghostColor(preview)).toBe(cueColors().blocked)
    expect(tool.statusHint()).toMatch(/pass through itself/)

    const steps = scene.undo_depth()
    tool.onPointerDown(at(1, 1, -1.5), down(1, 1))
    expect(onToast).not.toHaveBeenCalled()
    expect(onReshape).not.toHaveBeenCalled()
    expect(scene.undo_depth()).toBe(steps)
    // Still dragging: a valid destination then commits.
    tool.onPointerMove(at(2, 1, 1.4), down(2, 1))
    tool.onPointerDown(at(2, 1, 1.4), down(2, 1))
    expect(onReshape).toHaveBeenCalledTimes(1)
    expect(top(scene, id)).toBeCloseTo(1.4, 9)
  })

  it('moves both ends of an edge the snap lies on', () => {
    const scene = new Scene()
    const id = box(scene)
    const js = scene.snap(2, 0.5, 5, 0, 0, -1, 0.05)!
    const snap: Snap = { x: js.x(), y: js.y(), z: js.z(), kind: js.kind(), object: js.object(), element: js.element(), elementKind: js.element_kind() }
    js.free()
    const { tool, onReshape } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })
    tool.onPointerMove(snap, down(2, 0.5))
    expect(tool.statusHint()).toMatch(/edge — the faces around it fold/)
    tool.onPointerDown(snap, down(2, 0.5))
    tool.onPointerDown(at(snap.x, snap.y, snap.z + 0.5), down(2, 0.5))
    expect(onReshape).toHaveBeenCalledTimes(1)
    expect(top(scene, id)).toBeCloseTo(1.5, 9)
    expect(scene.object_watertight(id)).toBe(true)
  })

  it('carries a whole face: the box grows longer and stays square', () => {
    const scene = new Scene()
    const id = box(scene)
    // The end face at x = 2, picked where the cursor rests on it.
    const js = scene.snap(5, 0.5, 0.5, -1, 0, 0, 0.01)!
    const snap: Snap = { x: js.x(), y: js.y(), z: js.z(), kind: js.kind(), object: js.object(), element: js.element(), elementKind: js.element_kind() }
    js.free()
    expect(snap.elementKind).toBe('face')
    const { tool, onReshape } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id })
    tool.onPointerMove(snap, { origin: [5, 0.5, 0.5], direction: [-1, 0, 0] })
    expect(tool.statusHint()).toMatch(/pick up this face/)
    tool.onPointerDown(snap, { origin: [5, 0.5, 0.5], direction: [-1, 0, 0] })
    tool.onPointerDown(at(snap.x + 1, snap.y, snap.z), down(3, 0.5))
    expect(onReshape).toHaveBeenCalledTimes(1)
    expect(Array.from(scene.object_bounds(id, undefined))).toEqual([0, 0, 0, 3, 1, 1])
    expect(scene.object_watertight(id)).toBe(true)
  })

  it('leaves another object’s corner alone', () => {
    const scene = new Scene()
    const id = box(scene)
    const other = 999_999n
    const { tool } = makeTool(scene)
    tool.setEditContext({ kind: 'object', id: other })
    tool.onPointerMove(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).not.toMatch(/fold/)
  })
})

describe('Move outside an object', () => {
  it('still takes the whole object from its corner', () => {
    const scene = new Scene()
    const id = box(scene)
    const node: NodeRef = { kind: 'object', id } as NodeRef
    const { tool, acquire, onReshape } = makeTool(scene, [node])
    tool.onPointerMove(corner(id, 2, 1, 1), down(2, 1))
    expect(tool.statusHint()).not.toMatch(/fold/)
    tool.onPointerDown(corner(id, 2, 1, 1), down(2, 1))
    expect(acquire).toHaveBeenCalledTimes(1)
    expect(onReshape).not.toHaveBeenCalled()
    tool.cancel()
  })
})
