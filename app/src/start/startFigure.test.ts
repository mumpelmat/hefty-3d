import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getStartFigure, setStartFigure, startFigureBytes } from './startFigure'

describe('the figure a new model starts with', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    setStartFigure('woman')
    vi.unstubAllGlobals()
  })

  it('is the woman until the person picks another', () => {
    expect(getStartFigure()).toBe('woman')
    setStartFigure('cardboard')
    expect(getStartFigure()).toBe('cardboard')
  })

  it('reads the picked file, and nothing for an empty model', async () => {
    const fetched = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2])))
    vi.stubGlobal('fetch', fetched)
    expect(await startFigureBytes('cardboard')).toEqual(new Uint8Array([1, 2]))
    expect(String(fetched.mock.calls[0][0])).toContain('cardboard')
    expect(await startFigureBytes('none')).toBeNull()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('gives an empty model when the file cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    expect(await startFigureBytes('woman')).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    expect(await startFigureBytes('woman')).toBeNull()
  })

  // The manifest is stored uncompressed or not; the names are readable either way.
  it.each(['woman', 'cardboard'])('ships %s without a document id', (name) => {
    const bytes = readFileSync(join(__dirname, 'figures', `${name}.hew`))
    expect(bytes.subarray(0, 2).toString()).toBe('PK')
    expect(bytes.includes('document_id')).toBe(false)
  })
})
