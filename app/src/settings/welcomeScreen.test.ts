// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'hew.settings.showWelcome'

async function fresh() {
  vi.resetModules()
  return import('./welcomeScreen')
}

beforeEach(() => localStorage.clear())

describe('show the welcome screen on startup', () => {
  it('is on until turned off, then persists and tells its subscribers', async () => {
    const m = await fresh()
    expect(m.getShowWelcome()).toBe(true)
    const cb = vi.fn()
    const off = m.subscribe(cb)
    m.setShowWelcome(false)
    expect(cb).toHaveBeenCalledWith(false)
    expect(localStorage.getItem(KEY)).toBe('false')
    off()
    m.setShowWelcome(true)
    expect(cb).toHaveBeenCalledTimes(1)
    m.setShowWelcome(false)
    expect((await fresh()).getShowWelcome()).toBe(false)
  })

  it('follows another window and ignores junk', async () => {
    const m = await fresh()
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: 'false' }))
    expect(m.getShowWelcome()).toBe(false)
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: 'junk' }))
    expect(m.getShowWelcome()).toBe(false)
  })
})
