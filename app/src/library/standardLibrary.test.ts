/** The standard library: which address a build has, and one background pass. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { automaticSource, loadStandardLibrary, standardLibraryFor, standardLibraryRef } from './standardLibrary'
import { SRC, makeEnv, parts } from './sourcesTestKit'

beforeEach(() => localStorage.clear())

describe('the address', () => {
  it('is ours, another one, or none', () => {
    expect(standardLibraryFor({})).toBe('github:mumpelmat/hefty-catalog@library')
    expect(standardLibraryFor({ VITE_HEW_STANDARD_LIBRARY: 'github:me/mine' })).toBe('github:me/mine')
    expect(standardLibraryFor({ VITE_HEW_STANDARD_LIBRARY: '' })).toBe('')
  })
  it('is none where the catalog is hidden, unless one is named', () => {
    expect(standardLibraryFor({ VITE_HEW_CATALOG_URL: '' })).toBe('')
    expect(standardLibraryFor({ VITE_HEW_CATALOG_URL: '', VITE_HEW_STANDARD_LIBRARY: 'github:me/mine' })).toBe('github:me/mine')
  })
  it('counts as automatic only while both switches are on', () => {
    expect(automaticSource()).toBe(standardLibraryRef())
    localStorage.setItem('hew.settings.standardLibrary', 'false')
    expect(automaticSource()).toBeNull()
    localStorage.clear()
    localStorage.setItem('hew.settings.checkSources', 'false')
    expect(automaticSource()).toBeNull()
  })
})

describe('a background pass', () => {
  it('links the source and loads it, then does nothing until it is due', async () => {
    const env = makeEnv()
    env.server.publish(SRC, { name: 'Hefty', items: parts(2) })
    await loadStandardLibrary(env.sources, SRC)
    expect(env.store.items.size).toBe(2)
    env.fetcher.reset()
    await loadStandardLibrary(env.sources, SRC)
    expect(env.fetcher.calls).toEqual([])
    env.assertClean()
  })

  it('asks again at once after no connection, and hours later when nothing is there', async () => {
    const addSource = vi.fn()
    const sources = { listSources: async () => [], addSource, sync: vi.fn(), syncDue: vi.fn() }
    addSource.mockResolvedValue({ ok: false, code: 'offline' })
    await loadStandardLibrary(sources, SRC, { now: 1000 })
    addSource.mockResolvedValue({ ok: false, code: 'http_status', status: 404 })
    await loadStandardLibrary(sources, SRC, { now: 2000 })
    expect(addSource).toHaveBeenCalledTimes(2)
    await loadStandardLibrary(sources, SRC, { now: 3000 })
    expect(addSource).toHaveBeenCalledTimes(2)
    await loadStandardLibrary(sources, SRC, { now: 2000 + 6 * 3600_000 })
    expect(addSource).toHaveBeenCalledTimes(3)
    expect(sources.sync).not.toHaveBeenCalled()
  })
})
