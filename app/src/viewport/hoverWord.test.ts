import { describe, expect, it } from 'vitest'
import { hoverWordOf, type HoverWordScene } from './hoverWord'
import type { SelItem } from '../panels/treeModel'

const scene: HoverWordScene = {
  is_linked: (i) => i !== 1n,
  instance_def: (i) => i,
  component_has_nested_members: (d) => d === 3n,
}

describe('hoverWordOf', () => {
  it.each<[SelItem, string]>([
    [{ kind: 'object', id: 1n }, 'object'],
    [{ kind: 'group', id: 1n }, 'group'],
    [{ kind: 'instance', id: 1n }, 'component'],
    [{ kind: 'sketch', id: 1n }, 'sketch'],
    [{ kind: 'guide', id: 1n }, 'guide'],
    [{ kind: 'annotation', id: 1n }, 'annotation'],
    [{ kind: 'section', id: 1n }, 'section'],
    [{ kind: 'draft-edge', id: 0n, ctx: 'c', key: 'k' } as SelItem, 'line'],
    [{ kind: 'draft-curve', id: 0n, ctx: 'c', key: 'k' } as SelItem, 'line'],
    [{ kind: 'draft-region', id: 0n, ctx: 'c', key: 'k' } as SelItem, 'face'],
    [{ kind: 'draft-island', id: 0n, ctx: 'c', key: 'k' } as SelItem, 'face'],
  ])('%o', (item, word) => {
    expect(hoverWordOf(scene, item)).toBe(word)
  })

  it('names a linked copy as the thing it wraps', () => {
    expect(hoverWordOf(scene, { kind: 'instance', id: 2n })).toBe('object')
    expect(hoverWordOf(scene, { kind: 'instance', id: 3n })).toBe('group')
  })
})
