import { describe, expect, it, vi } from 'vitest'
import type { Scene } from '../wasm/loader'
import { EyedropperTool } from './EyedropperTool'
import { MATERIAL_SENTINEL } from './PaintTool'

const RAY = { origin: [0, 0, 5], direction: [0, 0, -1] } as never
const NONE = MATERIAL_SENTINEL

function setup(o: { face?: bigint; base?: bigint; instance?: bigint; inherited?: bigint; hit?: boolean; stale?: boolean }) {
  const freed = vi.fn()
  const scene = {
    pick_face: () => (o.hit === false ? undefined : { object: () => 3n, face: () => 4n, instance: () => o.instance, free: freed }),
    face_material: () => (o.stale ? undefined : { face: () => o.face ?? NONE, object_default: () => o.base ?? NONE, free: freed }),
    instance_expanded_members: () => [3n],
    instance_expanded_inherited: () => [o.inherited ?? NONE],
    material_info: (id: bigint) => ({ name: () => `M${id}`, free: freed }),
  } as unknown as Scene
  const onSample = vi.fn()
  return { tool: new EyedropperTool(scene, onSample), onSample }
}

describe('EyedropperTool', () => {
  it('takes what the face shows: its own paint, its Object\'s, then its placement\'s', () => {
    for (const [o, id] of [
      [{ face: 5n, base: 6n, instance: 9n, inherited: 7n }, 5n],
      [{ base: 6n, instance: 9n, inherited: 7n }, 6n],
      [{ instance: 9n, inherited: 7n }, 7n],
      [{ instance: 9n }, NONE],
      [{}, NONE],
    ] as const) {
      const { tool, onSample } = setup(o)
      tool.onPointerDown(null, RAY)
      expect(onSample.mock.calls).toEqual([[id]])
    }
  })

  it('takes nothing off the model, or from a face that has just gone', () => {
    for (const o of [{ hit: false }, { stale: true }]) {
      const { tool, onSample } = setup(o)
      tool.onPointerDown(null, RAY)
      expect(onSample).not.toHaveBeenCalled()
    }
  })

  it('names what a click would take', () => {
    const { tool } = setup({ face: 5n })
    expect(tool.hoverHint()).toBeNull()
    tool.onPointerMove(null, RAY)
    expect(tool.hoverHint()).toBe('M5')
    tool.onPointerLeave()
    expect(tool.hoverHint()).toBeNull()
    const bare = setup({})
    bare.tool.onPointerMove(null, RAY)
    expect(bare.tool.hoverHint()).toBe('No material')
  })
})
