/**
 * libraryStyles — the user's own styles: Library items of the category
 * `style`, `.hew` files in the `Styles/` folder that hold a style, its
 * pictures and nothing else.
 */
import { libraryStore } from '../io/libraryStore'
import { loadKernel } from '../wasm/loader'
import { Scene } from '../wasm/pkg/wasm_api.js'
import { scratchEdit } from '../wasm/scratchScene'
import type { PictureSource } from '../viewport/styleView'
import { readStyle, type StyleSettings } from './styleSettings'
import { styleThumbnail } from './styleThumbnails'
import { builtinPicture } from './builtinPictures'

/** The Library folder styles are kept in. */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- a folder name on disk
export const STYLES_FOLDER = 'Styles/'

export interface LibraryStyleRow {
  fileName: string
  name: string
  settings: StyleSettings
  pictures: PictureSource
  bytes: Uint8Array
}

/** The style in a Library item's bytes, or null when it holds none. */
export async function readStyleItem(fileName: string, bytes: Uint8Array): Promise<LibraryStyleRow | null> {
  await loadKernel()
  const scene = new Scene()
  try {
    scratchEdit(scene, { method: 'insert_style_item', bytes: Array.from(bytes) })
    const { styles } = JSON.parse(scene.styles_json()) as { styles: { id: number; name: string; settings: unknown }[] }
    if (styles.length === 0) return null
    const [style] = styles
    const settings = readStyle(style.settings)
    const images = new Map<string, Blob>()
    for (const name of [settings.background.picture?.image, ...settings.watermarks.map((w) => w.image)]) {
      if (name === undefined || images.has(name)) continue
      const own = scene.style_image_bytes(name)
      if (own !== undefined) images.set(name, new Blob([own as BlobPart]))
    }
    return { fileName, name: style.name, settings, pictures: (name) => builtinPicture(name) ?? Promise.resolve(images.get(name) ?? null), bytes }
  } finally {
    scene.free()
  }
}

/** Every style of the user's Library, by name. A file that holds none is
 *  skipped. */
export async function listLibraryStyles(): Promise<LibraryStyleRow[]> {
  const store = libraryStore()
  if (!store.available()) return []
  const rows: LibraryStyleRow[] = []
  for (const file of await store.list()) {
    // Only the Styles folder is read: the panel must not open every item.
    if (!file.fileName.startsWith(STYLES_FOLDER)) continue
    try {
      const row = await readStyleItem(file.fileName, await store.read(file.fileName))
      if (row !== null) rows.push(row)
    } catch {
      /* an unreadable file is the Library's concern, not the panel's */
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** A picture of the style in a Library item, as a `data:` URL; null when it
 *  cannot be drawn. */
export async function styleItemThumbnail(fileName: string, bytes: Uint8Array): Promise<string | null> {
  const row = await readStyleItem(fileName, bytes).catch(() => null)
  if (row === null) return null
  return new Promise((resolve) => {
    const have = styleThumbnail(row.settings, row.pictures, resolve)
    if (have !== null) resolve(have)
  })
}
