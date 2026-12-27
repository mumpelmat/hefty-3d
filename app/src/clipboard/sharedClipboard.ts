/**
 * sharedClipboard — a copy that reaches beyond this window: through the
 * system's clipboard into another program instance, from a browser tab into
 * the desktop app and back.
 *
 * The copied item travels in the clipboard's HTML, as data attributes of an
 * empty element, beside a short text for everything else that pastes. HTML is
 * the one format every browser, the webviews and the shell can all write and
 * read whole, and a program that shows it shows only the text.
 *
 * Reading asks no more than it has to. A key press reads the paste event the
 * browser sends for it, which needs no permission. A menu click has no such
 * event and uses the Clipboard API, which may ask the person; it is left out
 * while this window's own copy is certainly the last one.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- markup, MIME types and event names */
import { isTauri } from '../io/fileHost'

/** What is known of a copy besides its bytes (`ClipboardContent`). */
export interface SharedMeta {
  count: number
  kinds: string[]
  drawingCount: number
  placementAffine: number[] | null
}
export interface SharedCopy {
  bytes: Uint8Array
  meta: SharedMeta
}

/** A larger copy stays in this window (and this app's others). */
export const MAX_SHARED_BYTES = 48 * 1024 * 1024

const MARK = 'data-hefty-clipboard'

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** A copy as HTML, which shows `text`. One too large to share is the text
 *  alone, so that an earlier copy does not stay behind as the last one. */
export function encodeShared(copy: SharedCopy, text: string): string {
  const shown = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  if (copy.bytes.length > MAX_SHARED_BYTES) return `<span>${shown}</span>`
  const meta = toBase64(new TextEncoder().encode(JSON.stringify(copy.meta)))
  return `<span ${MARK}="1" data-meta="${meta}" data-item="${toBase64(copy.bytes)}">${shown}</span>`
}

/** The copy in the clipboard's HTML, or null when it holds none. The bytes
 *  are not trusted: the kernel checks them as it does any file. */
export function decodeShared(html: string | null): SharedCopy | null {
  if (html === null || !html.includes(MARK)) return null
  const attr = (name: string): string | null => new RegExp(`${name}="([A-Za-z0-9+/=]+)"`).exec(html)?.[1] ?? null
  const item = attr('data-item')
  if (item === null) return null
  try {
    const bytes = fromBase64(item)
    if (bytes.length === 0) return null
    const raw = JSON.parse(new TextDecoder().decode(fromBase64(attr('data-meta') ?? 'e30='))) as Partial<SharedMeta>
    const a = raw.placementAffine
    return {
      bytes,
      meta: {
        count: typeof raw.count === 'number' ? raw.count : -1,
        kinds: Array.isArray(raw.kinds) ? raw.kinds.filter((k) => typeof k === 'string') : [],
        drawingCount: typeof raw.drawingCount === 'number' ? raw.drawingCount : -1,
        placementAffine: Array.isArray(a) && a.length === 12 && a.every((n) => typeof n === 'number' && Number.isFinite(n)) ? a : null,
      },
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- is it ours

/** This window copied, and has not been left since: nobody else can have
 *  written the clipboard after it. */
let lastIsOurs = false
if (typeof window !== 'undefined') {
  window.addEventListener('blur', () => { lastIsOurs = false })
}

// ---------------------------------------------------------------- write

/** Puts both forms into the clipboard through a copy event, which works in
 *  every browser, on a page without https too, and is never filtered. Only
 *  inside a click or key press. */
function writeByEvent(html: string, text: string): boolean {
  let done = false
  const fill = (e: ClipboardEvent): void => {
    if (e.clipboardData === null) return
    e.clipboardData.setData('text/html', html)
    e.clipboardData.setData('text/plain', text)
    e.preventDefault()
    e.stopImmediatePropagation()
    done = true
  }
  // Safari copies without a selection only when asked beforehand.
  const allow = (e: Event): void => e.preventDefault()
  document.addEventListener('copy', fill, true)
  document.addEventListener('beforecopy', allow, true)
  try {
    document.execCommand?.('copy')
  } catch {
    /* the other way is tried */
  } finally {
    document.removeEventListener('copy', fill, true)
    document.removeEventListener('beforecopy', allow, true)
  }
  return done
}

/** The desktop's write under way. */
let sharing: Promise<void> = Promise.resolve()

/** Offer a copy to other windows and programs. `text` is what a program that
 *  is not Hefty pastes. Called while the click or key press is handled. */
export function shareCopy(copy: SharedCopy, text: string): void {
  lastIsOurs = true
  const html = encodeShared(copy, text)
  if (isTauri) {
    sharing = import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<void>('clipboard_share', new TextEncoder().encode(`${text}\0${html}`) as never))
      .catch(() => { /* the copy still works in this program */ })
    return
  }
  if (writeByEvent(html, text)) return
  try {
    const blob = (type: string, s: string): Blob => new Blob([s], { type })
    void navigator.clipboard
      ?.write([new ClipboardItem({ 'text/html': blob('text/html', html), 'text/plain': blob('text/plain', text) })])
      .catch(() => {})
  } catch {
    /* no clipboard here: the copy still works in this window */
  }
}

// ---------------------------------------------------------------- read

/** The paste event a key press is about to bring, if it brings one. */
let keyed: Promise<string | null> | null = null
/** How long after the key press the event may take. */
const EVENT_MS = 250

/** Call when a paste key is pressed and left to the browser: the read that
 *  follows takes the event's HTML. */
export function expectPasteEvent(): void {
  if (isTauri || lastIsOurs) return
  keyed = new Promise((resolve) => {
    const end = (html: string | null): void => {
      clearTimeout(timer)
      window.removeEventListener('paste', on, true)
      resolve(html)
    }
    const on = (e: ClipboardEvent): void => {
      e.preventDefault()
      end(e.clipboardData?.getData('text/html') ?? null)
    }
    const timer = setTimeout(() => end(null), EVENT_MS)
    window.addEventListener('paste', on, true)
  })
}

/** Whether this window can look for a copy made elsewhere without a key. */
export function canReadShared(): boolean {
  return isTauri || typeof globalThis.navigator?.clipboard?.read === 'function'
}

async function readByApi(): Promise<string | null> {
  if (typeof globalThis.navigator?.clipboard?.read !== 'function') return null
  try {
    // Chrome filters what it hands out unless told not to.
    const read = navigator.clipboard.read.bind(navigator.clipboard) as (o?: { unsanitized: string[] }) => Promise<ClipboardItem[]>
    const items = await read({ unsanitized: ['text/html'] }).catch((e: unknown) => {
      if (e instanceof TypeError) return read()
      throw e
    })
    for (const item of items) {
      if (item.types.includes('text/html')) return await (await item.getType('text/html')).text()
    }
  } catch {
    /* refused by the person or the browser */
  }
  return null
}

/** The copy in the system's clipboard, when there is one of Hefty's and it
 *  can be newer than this window's own. */
export async function readShared(): Promise<SharedCopy | null> {
  const event = keyed
  keyed = null
  if (lastIsOurs) return null
  if (isTauri) {
    try {
      await sharing
      const { invoke } = await import('@tauri-apps/api/core')
      const raw = await invoke<ArrayBuffer | null>('clipboard_shared')
      return raw === null || raw === undefined || raw.byteLength === 0 ? null : decodeShared(new TextDecoder().decode(raw))
    } catch {
      return null
    }
  }
  const html = event === null ? null : await event
  // "Paste without formatting" brings an event that holds text alone.
  return decodeShared(html === null || html === '' ? await readByApi() : html)
}
