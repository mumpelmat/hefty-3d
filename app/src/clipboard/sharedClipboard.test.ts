// @vitest-environment jsdom
/** The clipboard's HTML that carries a copy between windows, instances and
 *  browsers. The real clipboards are `e2e/clipboard-shared.spec.ts`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockInvoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke: mockInvoke }))

const META = { count: 2, kinds: ['object', 'group'], drawingCount: 0, placementAffine: [1, 0, 0, 5, 0, 1, 0, 6, 0, 0, 1, 7] }
const BYTES = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) & 255)

async function load(tauri: boolean) {
  if (tauri) Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true })
  // @ts-expect-error — jsdom has no such property unless a test set it.
  else delete window.__TAURI_INTERNALS__
  vi.resetModules()
  return { shared: await import('./sharedClipboard'), model: await import('./modelClipboard') }
}

beforeEach(() => void mockInvoke.mockReset())
afterEach(() => {
  // @ts-expect-error — see load.
  delete window.__TAURI_INTERNALS__
  vi.unstubAllGlobals()
})

describe('the HTML of a copy', () => {
  it('brings the bytes and what is known of them back', async () => {
    const { shared } = await load(false)
    const html = shared.encodeShared({ bytes: BYTES, meta: META }, '2 <b> & more')
    expect(html).toContain('2 &lt;b> &amp; more')
    expect(shared.decodeShared(`<html><body><!--StartFragment-->${html}<!--EndFragment--></body></html>`)).toEqual({ bytes: BYTES, meta: META })
  })

  it('finds nothing in other HTML, or in a copy that is damaged', async () => {
    const { shared } = await load(false)
    for (const html of [null, '', '<b>Text</b>', '<span data-hefty-clipboard="1">x</span>', '<span data-hefty-clipboard="1" data-item="A">x</span>', '<span data-hefty-clipboard="1" data-item="AAAA" data-meta="AAAA">x</span>']) {
      expect(shared.decodeShared(html)).toBeNull()
    }
  })

  it('takes a copy whose details are of another shape without them', async () => {
    const { shared } = await load(false)
    const meta = btoa(JSON.stringify({ kinds: 7, placementAffine: [1, 2] }))
    expect(shared.decodeShared(`<span data-hefty-clipboard="1" data-item="AQID" data-meta="${meta}"></span>`)).toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      meta: { count: -1, kinds: [], drawingCount: -1, placementAffine: null },
    })
  })
})

describe('in the desktop app', () => {
  it('writes the text and the HTML, and takes the copy of another instance', async () => {
    const { shared, model } = await load(true)
    mockInvoke.mockResolvedValue(undefined)
    shared.shareCopy({ bytes: BYTES, meta: META }, '2 items')
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalled())
    const [command, body] = mockInvoke.mock.calls[0] as [string, Uint8Array]
    expect(command).toBe('clipboard_share')
    const [text, html] = new TextDecoder().decode(body).split('\0')
    expect(text).toBe('2 items')

    // Its own copy is the last one until the window is left.
    mockInvoke.mockReset()
    expect(await shared.readShared()).toBeNull()
    expect(mockInvoke).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('blur'))
    mockInvoke.mockResolvedValue(new TextEncoder().encode(html).buffer)
    await model.refreshClipboardFromShared()
    expect(model.getClipboard()).toMatchObject({ count: 2, kinds: META.kinds, placementAffine: META.placementAffine, linkSource: null })
    expect(model.getClipboard()?.bytes).toEqual(BYTES)
  })

  it('keeps what it holds when the clipboard has no copy of Hefty\'s', async () => {
    const { model } = await load(true)
    mockInvoke.mockResolvedValue(undefined)
    const own = await model.setClipboardBytes(new Uint8Array([1]), 1, ['object'], 'w', null)
    mockInvoke.mockResolvedValue(new ArrayBuffer(0))
    await model.refreshClipboardFromShared()
    expect(model.getClipboard()).toBe(own)
  })
})

describe('in a browser', () => {
  it('a paste key reads the event the browser sends, without the Clipboard API', async () => {
    const { shared } = await load(false)
    const read = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { read } })
    shared.expectPasteEvent()
    const event = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { getData: (type: string) => (type === 'text/html' ? shared.encodeShared({ bytes: BYTES, meta: META }, 'x') : '') },
    })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect((await shared.readShared())?.bytes).toEqual(BYTES)
    expect(read).not.toHaveBeenCalled()
  })

  it('without an event, and refused by the person, there is nothing', async () => {
    const { shared } = await load(false)
    vi.stubGlobal('navigator', { clipboard: { read: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')) } })
    shared.expectPasteEvent()
    expect(await shared.readShared()).toBeNull()
    expect(shared.canReadShared()).toBe(true)
  })
})
