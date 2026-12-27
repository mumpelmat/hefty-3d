/** `useStyles` against an in-memory document. */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILTIN_STYLES, builtinSettings, builtinStyle } from './builtinStyles'
import { fakeStylesScene } from './stylesTestKit'
import { useStyles } from './useStyles'

const PENCIL = builtinStyle('pencil')!
const NIGHT = builtinStyle('night')!

function setup() {
  const scene = fakeStylesScene()
  const show = vi.fn()
  const markDirty = vi.fn()
  const onError = vi.fn()
  const hook = renderHook((p: { scene: ReturnType<typeof fakeStylesScene>; docGeneration: number }) =>
    useStyles({ ...p, docRev: 0, show, markDirty, onError }), { initialProps: { scene, docGeneration: 0 } })
  return { scene, show, markDirty, onError, ...hook }
}
const now = (s: ReturnType<typeof setup>) => s.result.current

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('useStyles', () => {
  it('starts without a style and shows none', () => {
    const s = setup()
    expect(now(s).active).toBeNull()
    expect(s.show).toHaveBeenLastCalledWith(null, expect.anything())
    expect(s.markDirty).not.toHaveBeenCalled()
  })

  it('takes a preset into the document once, however often it is chosen', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Bleistift'))
    expect(s.scene.list.map((x) => x.name)).toEqual(['Bleistift'])
    expect(now(s).origin).toBe(PENCIL)
    expect(now(s).changed).toBe(false)
    expect(s.show).toHaveBeenLastCalledWith(builtinSettings(PENCIL), expect.anything())
    act(() => now(s).takeBuiltin(NIGHT, 'Nacht'))
    act(() => now(s).takeBuiltin(PENCIL, 'Bleistift'))
    expect(s.scene.list).toHaveLength(2)
    expect(now(s).active?.name).toBe('Bleistift')
    expect(s.markDirty).toHaveBeenCalledTimes(3)
  })

  it('shows a change at once and stores it when it rests', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    const before = s.scene.writes
    for (const width of [2, 3, 4]) {
      const { settings } = now(s).active!
      act(() => now(s).change({ ...settings, edges: { ...settings.edges, width } }))
    }
    expect(now(s).active?.settings.edges.width).toBe(4)
    expect(s.scene.writes).toBe(before)
    act(() => void vi.advanceTimersByTime(400))
    expect(s.scene.writes).toBe(before + 1)
    expect((s.scene.list[0].settings.edges as { width: number }).width).toBe(4)
    expect(now(s).changed).toBe(true)
    // A changed copy is the person's own: the preset comes in beside it.
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    expect(s.scene.list).toHaveLength(2)
  })

  it('flush stores what has not come to rest, once', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    const { settings } = now(s).active!
    act(() => now(s).change({ ...settings, edges: { ...settings.edges, width: 7 } }))
    act(() => now(s).flush())
    expect((s.scene.list[0].settings.edges as { width: number }).width).toBe(7)
    const { writes } = s.scene
    act(() => void vi.advanceTimersByTime(1000))
    expect(s.scene.writes).toBe(writes)
  })

  it('reset goes back to the preset', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    const { settings } = now(s).active!
    act(() => now(s).change({ ...settings, background: { ...settings.background, color: '#ff0000' } }))
    act(() => now(s).flush())
    act(() => now(s).reset())
    expect(now(s).active?.settings).toEqual(builtinSettings(PENCIL))
    expect(now(s).changed).toBe(false)
  })

  it('keeps members a later release added', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    s.scene.list[0].settings.later = { a: 1 }
    act(() => now(s).refresh())
    const { settings } = now(s).active!
    act(() => now(s).change({ ...settings, edges: { ...settings.edges, width: 7 } }))
    act(() => now(s).flush())
    expect(s.scene.list[0].settings.later).toEqual({ a: 1 })
  })

  it('a pending change never lands in the next document', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    const { settings } = now(s).active!
    act(() => now(s).change({ ...settings, edges: { ...settings.edges, width: 7 } }))
    const other = fakeStylesScene()
    const id = other.add_style('Other', '{}')
    other.set_active_style(id)
    const { writes } = other
    s.rerender({ scene: other, docGeneration: 1 })
    act(() => void vi.advanceTimersByTime(1000))
    expect(other.writes).toBe(writes)
    expect(now(s).active?.name).toBe('Other')
  })

  it('duplicates, renames and removes', () => {
    const s = setup()
    act(() => now(s).takeBuiltin(PENCIL, 'Pencil'))
    act(() => now(s).duplicate(now(s).active!.id))
    expect(s.scene.list).toHaveLength(2)
    act(() => now(s).rename(now(s).active!.id, 'Mine'))
    expect(now(s).active?.name).toBe('Mine')
    const { writes } = s.scene
    act(() => now(s).rename(now(s).active!.id, '  '))
    expect(s.scene.writes).toBe(writes)
    act(() => now(s).remove(now(s).active!.id))
    expect(now(s).active).toBeNull()
    expect(now(s).entries).toHaveLength(1)
  })

  it('purge removes what neither the view nor a Scene is drawn in', () => {
    const s = setup()
    for (const id of ['pencil', 'night', 'clay']) act(() => now(s).takeBuiltin(builtinStyle(id)!, id))
    s.scene.scenes = [{ style: s.scene.list[0].id }, { style: null }, {}]
    expect(now(s).unused().map((e) => e.name)).toEqual(['night'])
    act(() => now(s).removeUnused())
    expect(now(s).entries.map((e) => e.name)).toEqual(['pencil', 'clay'])
    expect(now(s).active?.name).toBe('clay')
    const { writes } = s.scene
    act(() => now(s).removeUnused())
    expect(s.scene.writes).toBe(writes)
  })

  it('reports an error of the kernel and marks nothing changed', () => {
    const s = setup()
    act(() => now(s).rename(99, 'x'))
    expect(s.onError).toHaveBeenCalledOnce()
    expect(s.markDirty).not.toHaveBeenCalled()
  })

  it('no two presets look the same', () => {
    expect(new Set(BUILTIN_STYLES.map((b) => JSON.stringify(builtinSettings(b)))).size).toBe(BUILTIN_STYLES.length)
  })
})
