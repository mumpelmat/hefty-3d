import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useShadows, type ShadowsScene } from './useShadows'

function fakeScene(): ShadowsScene & { json: string | undefined; writes: number } {
  return {
    json: undefined, writes: 0,
    shadows_json() { return this.json },
    set_shadows_json(j) { this.json = j ?? undefined; this.writes++ },
  }
}

describe('useShadows', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  function setup() {
    const scene = fakeScene()
    const show = vi.fn()
    const markDirty = vi.fn()
    const base = { scene, docGeneration: 0, locale: 'en', show, markDirty, onError: vi.fn() }
    const h = renderHook((p: Partial<typeof base>) => useShadows({ ...base, ...p }), { initialProps: {} })
    return { scene, show, markDirty, ...h }
  }

  it('writes nothing into a document until shadows are turned on', () => {
    const s = setup()
    expect(s.result.current.settings).toBeNull()
    expect(s.show).toHaveBeenLastCalledWith(null, false)
    expect(s.scene.writes).toBe(0)
    act(() => s.result.current.toggle())
    expect(s.result.current.on).toBe(true)
    expect(s.result.current.settings?.place).toBe('Mainz')
    expect(s.markDirty).toHaveBeenCalledTimes(1)
    act(() => s.result.current.toggle())
    expect(s.result.current.on).toBe(false)
    // The place and the time are kept for the next time.
    expect(JSON.parse(s.scene.json!)).toMatchObject({ on: false, place: 'Mainz' })
  })

  it('a drag shows coarse at once and is one write', () => {
    const s = setup()
    act(() => s.result.current.toggle())
    const { writes } = s.scene
    for (const minute of [600, 610, 620]) act(() => s.result.current.change({ ...s.result.current.settings!, minute }, false))
    expect(s.scene.writes).toBe(writes)
    expect(s.show.mock.lastCall?.[1]).toBe(true)
    act(() => void vi.advanceTimersByTime(1000))
    expect(s.scene.writes).toBe(writes + 1)
    expect(s.show.mock.lastCall?.[1]).toBe(false)
    expect(JSON.parse(s.scene.json!).minute).toBe(620)
  })

  it('a pending change is stored by flush, and never lands in the next document', () => {
    const s = setup()
    act(() => s.result.current.toggle())
    act(() => s.result.current.change({ ...s.result.current.settings!, minute: 600 }, false))
    act(() => s.result.current.flush())
    expect(JSON.parse(s.scene.json!).minute).toBe(600)
    act(() => s.result.current.change({ ...s.result.current.settings!, minute: 700 }, false))
    const other = fakeScene()
    s.rerender({ scene: other, docGeneration: 1 })
    act(() => void vi.advanceTimersByTime(1000))
    expect(other.writes).toBe(0)
    expect(s.result.current.settings).toBeNull()
  })
})
