/**
 * Image export (File ▸ Export… ▸ PNG / JPEG): the view, or every Scene, as
 * a raster picture. The pixels come from the print pass
 * (viewport/printPass.ts `renderPrintPages`), which already renders the
 * live camera or a Scene's pose with its hidden sets and section plane;
 * this module holds the pure parts — the size presets, the per-Scene file
 * names, and a store-only ZIP for several Scenes in a browser download.
 */

import { t } from '@lingui/core/macro'

export type ImageFormat = 'png' | 'jpeg'

/** How large the picture is, relative to the viewport or as a fixed width;
 *  the height always follows the viewport's aspect. */
export type ImageSizePreset = '1x' | '2x' | '4x' | 'w1920' | 'w3840'

export interface ImageExportOptions {
  size: ImageSizePreset
  style: 'shaded' | 'lineart'
  /** PNG only: no background behind the model. */
  transparent: boolean
  /** JPEG only, 0..1. */
  quality: number
  /** One picture per saved Scene instead of the current view. */
  allScenes: boolean
}

export const DEFAULT_IMAGE_OPTIONS: ImageExportOptions = {
  size: '2x',
  style: 'shaded',
  transparent: false,
  quality: 0.92,
  allScenes: false,
}

export const IMAGE_SIZE_PRESETS: readonly ImageSizePreset[] = ['1x', '2x', '4x', 'w1920', 'w3840']

export function imageSizeLabel(p: ImageSizePreset): string {
  switch (p) {
    case '1x': return t`Viewport size`
    case '2x': return t`2 × viewport`
    case '4x': return t`4 × viewport`
    case 'w1920': return t`1920 pixels wide (Full HD)`
    case 'w3840': return t`3840 pixels wide (4K)`
  }
}

export function isImageSizePreset(v: unknown): v is ImageSizePreset {
  return typeof v === 'string' && (IMAGE_SIZE_PRESETS as readonly string[]).includes(v)
}

/**
 * The picture's pixel size for a preset: the viewport's CSS size times the
 * factor (or scaled to the fixed width), the aspect kept. A side over the
 * GPU's largest render target (`maxSide`) scales the WHOLE picture down so
 * it fits — the aspect never changes and nothing is cropped.
 */
export function imagePixelSize(
  viewport: { width: number; height: number },
  preset: ImageSizePreset,
  maxSide: number,
): { width: number; height: number } {
  const vw = Math.max(1, viewport.width)
  const vh = Math.max(1, viewport.height)
  let w: number
  let h: number
  switch (preset) {
    case '1x': w = vw; h = vh; break
    case '2x': w = vw * 2; h = vh * 2; break
    case '4x': w = vw * 4; h = vh * 4; break
    case 'w1920': w = 1920; h = (1920 * vh) / vw; break
    case 'w3840': w = 3840; h = (3840 * vh) / vw; break
  }
  const limit = Math.max(1, maxSide)
  const k = Math.min(1, limit / w, limit / h)
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

/** A Scene name made safe for a file name (path separators and the
 *  characters Windows refuses become `_`), never empty. */
export function safeFilePart(name: string): string {
  // oxlint-disable-next-line no-control-regex -- the C0 controls are what a file name cannot hold
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')
  return cleaned === '' ? '_' : cleaned
}

/** The file name of each Scene's picture: `<base>-<Scene>.<ext>`, with a
 *  counter where two Scenes would share a name. */
export function sceneImageNames(base: string, sceneNames: readonly string[], ext: string): string[] {
  const seen = new Map<string, number>()
  return sceneNames.map((n) => {
    const stem = `${base}-${safeFilePart(n)}`
    const count = (seen.get(stem.toLowerCase()) ?? 0) + 1
    seen.set(stem.toLowerCase(), count)
    return count === 1 ? `${stem}.${ext}` : `${stem} (${count}).${ext}`
  })
}

/** The path of a sibling file: `name` in the folder of `path`. */
export function siblingPath(path: string, name: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut < 0 ? name : path.slice(0, cut + 1) + name
}

// ---------------------------------------------------------------- ZIP

let crcTable: Uint32Array | null = null
function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * A ZIP archive of `files`, stored (no compression: PNG and JPEG are
 * compressed already), with UTF-8 names. Enough for a handful of pictures;
 * no ZIP64, so the whole archive stays under 4 GiB.
 */
export function storeZip(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const crc = crc32(f.bytes)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // UTF-8 names
    lv.setUint16(8, 0, true) // stored
    lv.setUint32(14, crc, true)
    lv.setUint32(18, f.bytes.length, true)
    lv.setUint32(22, f.bytes.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, f.bytes.length, true)
    cv.setUint32(24, f.bytes.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)
    locals.push(local, f.bytes)
    centrals.push(central)
    offset += local.length + f.bytes.length
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  const out = new Uint8Array(offset + centralSize + 22)
  let at = 0
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
