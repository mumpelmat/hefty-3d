import { describe, expect, it } from 'vitest'
import type { NodeRef } from '../panels/treeModel'
import { escapeClearsSelection } from './escapeSelection'

const box: NodeRef = { kind: 'object', id: 1n }
const other: NodeRef = { kind: 'object', id: 2n }

describe('escapeClearsSelection', () => {
  it('has nothing to clear with nothing selected', () => {
    expect(escapeClearsSelection({ nodes: [], others: 0 }, [])).toBe(false)
    expect(escapeClearsSelection({ nodes: [], others: 0 }, [box])).toBe(false)
  })

  it('clears nodes, and any other kind of entry', () => {
    expect(escapeClearsSelection({ nodes: [box], others: 0 }, [])).toBe(true)
    expect(escapeClearsSelection({ nodes: [], others: 1 }, [])).toBe(true)
  })

  it('does not count the open object, which opening it left selected', () => {
    expect(escapeClearsSelection({ nodes: [box], others: 0 }, [box])).toBe(false)
    expect(escapeClearsSelection({ nodes: [box], others: 0 }, [other, box])).toBe(false)
  })

  it('counts anything beside or instead of the open object', () => {
    expect(escapeClearsSelection({ nodes: [other], others: 0 }, [box])).toBe(true)
    expect(escapeClearsSelection({ nodes: [box, other], others: 0 }, [box])).toBe(true)
    expect(escapeClearsSelection({ nodes: [box], others: 1 }, [box])).toBe(true)
  })
})
