/**
 * Section planes carried by Move and Rotate (sectionCarry.ts), against the
 * REAL compiled wasm kernel: the planes move, turn and copy with the rest of
 * the selection, in one undo step, and the tool reports where they landed.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import { MoveTool } from './MoveTool'
import { RotateTool } from './RotateTool'
import { buildSectionPreview, copySections, type SectionHooks } from './sectionCarry'
import { readSectionPlanes } from '../scenes/scenesModel'
import type { Snap } from './types'
import type { Ray } from '../viewport/math'
import type { NodeRef } from '../panels/treeModel'

vi.mock('../platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../platform')>()
  return { ...actual, isMac: true, COPY_MODIFIER_KEY: 'Alt', COPY_MODIFIER_LABEL: 'Option' }
})

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

const rayAt = (x: number, y = 0): Ray => ({ origin: [x, y, 5], direction: [0, 0, -1] })
const snapAt = (x: number, y = 0): Snap => ({ x, y, z: 0, kind: 'ground' })
const key = (k: string): KeyboardEvent =>
  ({ key: k, repeat: false, preventDefault: () => { /* no-op */ } }) as unknown as KeyboardEvent
const type = (tool: MoveTool | RotateTool, text: string): void => {
  for (const ch of text) tool.onKey(key(ch))
}

/** Two planes: one at x = 1 facing +X (on), one at y = 1 facing +Y (off). */
function twoPlanes() {
  const scene = new Scene()
  const a = BigInt(scene.add_section_plane('A', 1, 0, 0, 1, 0, 0, true))
  const b = BigInt(scene.add_section_plane('B', 0, 1, 0, 0, 1, 0, false))
  const landed: bigint[][] = []
  const hooks: SectionHooks = {
    outline: () => [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
    landed: (ids) => { landed.push([...ids]) },
  }
  return { scene, a, b, landed, hooks, depth: scene.undo_depth() }
}

const planeOf = (scene: Scene, id: bigint) => {
  const p = readSectionPlanes(scene).find((x) => x.id === Number(id))
  if (p === undefined) throw new Error(`no plane ${id}`)
  return p
}
const close = (v: readonly number[], want: readonly number[]): void => {
  v.forEach((x, i) => expect(x).toBeCloseTo(want[i], 9))
}

function moveTool(s: ReturnType<typeof twoPlanes>, nodes: NodeRef[] = []) {
  const onCommit = vi.fn()
  const onToast = vi.fn()
  const preview = new THREE.Group()
  const tool = new MoveTool(s.scene, preview, null, nodes, onCommit, onToast)
  tool.setCarriedSections([s.a, s.b])
  tool.setSectionHooks(s.hooks)
  return { tool, onCommit, onToast, preview }
}

function clickMove(tool: MoveTool, x: number): void {
  tool.onPointerDown(snapAt(0), rayAt(0))
  tool.onPointerMove(snapAt(x), rayAt(x))
  tool.onPointerDown(snapAt(x), rayAt(x))
}

describe('Move carries the selected section planes', () => {
  it('moves every plane by the clicked vector in one undo step, the planes staying selected', () => {
    const s = twoPlanes()
    const { tool, onCommit, onToast } = moveTool(s)
    expect(tool.clickAcquire()).toBeNull()
    tool.onPointerDown(snapAt(0), rayAt(0))
    tool.onPointerMove(snapAt(2), rayAt(2))
    tool.onPointerDown(snapAt(2), rayAt(2))
    expect(onToast).not.toHaveBeenCalled()
    close(planeOf(s.scene, s.a).origin, [3, 0, 0])
    close(planeOf(s.scene, s.b).origin, [2, 1, 0])
    expect(planeOf(s.scene, s.b).active).toBe(false)
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
    expect(s.landed).toEqual([[s.a, s.b]])
    expect(onCommit).toHaveBeenCalledTimes(1)
    s.scene.scene_undo().free()
    close(planeOf(s.scene, s.a).origin, [1, 0, 0])
    close(planeOf(s.scene, s.b).origin, [0, 1, 0])
  })

  it('the ghost draws each plane while the move is under way', () => {
    const s = twoPlanes()
    const { tool, preview } = moveTool(s)
    tool.onPointerDown(snapAt(0), rayAt(0))
    tool.onPointerMove(snapAt(1), rayAt(1))
    let lines = 0
    preview.traverse((o) => { if (o instanceof THREE.LineSegments) lines += 1 })
    expect(lines).toBeGreaterThan(0)
  })

  it('a retyped distance redoes the move from where the planes were', () => {
    const s = twoPlanes()
    const { tool } = moveTool(s)
    clickMove(tool, 2)
    type(tool, '5')
    tool.onKey(key('Enter'))
    close(planeOf(s.scene, s.a).origin, [6, 0, 0])
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
  })

  it('moves a sketch and a plane together in one undo step', () => {
    const s = twoPlanes()
    const sketch = s.scene.begin_sketch_on_plane(0, 0, 0, 0, 0, 1)
    s.scene.sketch_add_segment(sketch, 0, 0, 0, 1, 0, 0)
    const depth = s.scene.undo_depth()
    const { tool, onToast } = moveTool(s, [{ kind: 'sketch', id: sketch }])
    tool.setCarriedSections([s.a])
    clickMove(tool, 2)
    expect(onToast).not.toHaveBeenCalled()
    close(planeOf(s.scene, s.a).origin, [3, 0, 0])
    expect(s.scene.undo_depth()).toBe(depth + 1)
  })

  it('a copy adds a plane at the moved pose, keeping its state; the source stays', () => {
    const s = twoPlanes()
    const { tool } = moveTool(s)
    tool.setCarriedSections([s.a])
    tool.onKey(key('Alt'))
    clickMove(tool, 2)
    const planes = readSectionPlanes(s.scene)
    expect(planes).toHaveLength(3)
    close(planeOf(s.scene, s.a).origin, [1, 0, 0])
    const copy = s.landed[0][0]
    expect(copy).not.toBe(s.a)
    close(planeOf(s.scene, copy).origin, [3, 0, 0])
    close(planeOf(s.scene, copy).normal, [1, 0, 0])
    expect(planeOf(s.scene, copy).active).toBe(true)
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
    s.scene.scene_undo().free()
    expect(readSectionPlanes(s.scene)).toHaveLength(2)
  })

  it('3x lays three copies from the ORIGINAL plane in one undo step', () => {
    const s = twoPlanes()
    const { tool } = moveTool(s)
    tool.setCarriedSections([s.a])
    tool.onKey(key('Alt'))
    clickMove(tool, 2)
    type(tool, '3x')
    tool.onKey(key('Enter'))
    const copies = s.landed[1]
    expect(copies).toHaveLength(3)
    expect(copies.map((id) => planeOf(s.scene, id).origin[0])).toEqual([3, 5, 7])
    expect(readSectionPlanes(s.scene)).toHaveLength(5)
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
  })
})

describe('Rotate carries the selected section planes', () => {
  it('turns a plane about the pivot: origin and normal both follow, in one undo step', () => {
    const s = twoPlanes()
    const onCommit = vi.fn()
    const tool = new RotateTool(s.scene, new THREE.Group(), null, [], onCommit, vi.fn())
    tool.setCarriedSections([s.a])
    tool.setSectionHooks(s.hooks)
    tool.onPointerMove(snapAt(0, 0), rayAt(0, 0))
    tool.onPointerDown(snapAt(0, 0), rayAt(0, 0)) // pivot
    tool.onPointerDown(snapAt(1, 0), rayAt(1, 0)) // reference arm
    tool.onPointerMove(snapAt(0, 1), rayAt(0, 1))
    tool.onPointerDown(snapAt(0, 1), rayAt(0, 1)) // a quarter turn
    close(planeOf(s.scene, s.a).origin, [0, 1, 0])
    close(planeOf(s.scene, s.a).normal, [0, 1, 0])
    expect(s.landed).toEqual([[s.a]])
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
  })

  it('a copy turns a new plane and leaves the source', () => {
    const s = twoPlanes()
    const tool = new RotateTool(s.scene, new THREE.Group(), null, [], vi.fn(), vi.fn())
    tool.setCarriedSections([s.a])
    tool.setSectionHooks(s.hooks)
    tool.onKey(key('Alt'))
    tool.onPointerMove(snapAt(0, 0), rayAt(0, 0))
    tool.onPointerDown(snapAt(0, 0), rayAt(0, 0))
    tool.onPointerDown(snapAt(1, 0), rayAt(1, 0))
    tool.onPointerMove(snapAt(0, 1), rayAt(0, 1))
    tool.onPointerDown(snapAt(0, 1), rayAt(0, 1))
    close(planeOf(s.scene, s.a).origin, [1, 0, 0])
    const copy = s.landed[0][0]
    close(planeOf(s.scene, copy).origin, [0, 1, 0])
    expect(s.scene.undo_depth()).toBe(s.depth + 1)
  })
})

describe('sectionCarry helpers', () => {
  it('copySections lays every plane once per affine, placement-major', () => {
    const s = twoPlanes()
    const shift = (x: number) => new Float64Array([1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0])
    const copies = copySections(s.scene, [s.a, s.b], [shift(1), shift(2)])
    expect(copies.map((id) => planeOf(s.scene, id).origin)).toEqual([[2, 0, 0], [1, 1, 0], [3, 0, 0], [2, 1, 0]])
  })

  it('buildSectionPreview outlines each plane it has corners for', () => {
    const line = buildSectionPreview({ outline: (id) => (id === 1n ? [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] : null) }, [1n, 2n])
    expect(line?.geometry.getAttribute('position').count).toBe(8)
    expect(buildSectionPreview({ outline: () => null }, [1n])).toBeNull()
    expect(buildSectionPreview(null, [1n])).toBeNull()
  })
})
