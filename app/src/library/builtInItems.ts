/**
 * builtInItems — the materials and styles that come with the app, as Library
 * items: the same bytes a saved one has, made when the Library first shows
 * them and never written to the folder. They are read-only (`isBuiltInItem`):
 * paint with one, use one, or save a copy to change it.
 */
import type { I18n } from '@lingui/core'
import { loadKernel } from '../wasm/loader'
import { Scene } from '../wasm/pkg/wasm_api.js'
import { scratchEdit } from '../wasm/scratchScene'
import { BUILTIN_STYLES, builtinSettings, builtinStyle, type BuiltinStyle } from '../styles/builtinStyles'
import { writeStyle } from '../styles/styleSettings'
import { readItemSummary } from './itemFiles'
import { BUILT_IN_PREFIX, buildLibraryItem } from './libraryModel'
import { STARTER_MATERIALS, buildStarterItem, starterId } from './starterMaterials'
import type { LibraryItem } from './types'

const MATERIAL = `${BUILT_IN_PREFIX}material/`
const STYLE = `${BUILT_IN_PREFIX}style/`

export interface BuiltInItem {
  item: LibraryItem
  bytes: Uint8Array
}

/** Where the pictures of the materials are, loaded when first listed. */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- how the bundler hands them over
const PICTURES = import.meta.glob<string>('./pictures/*.jpg', { query: '?url', import: 'default' })

async function pictureBytes(key: string): Promise<Uint8Array> {
  const answer = await fetch(await PICTURES[`./pictures/${key}.jpg`]())
  if (!answer.ok) throw new Error(`the picture ${key} cannot be read`)
  return new Uint8Array(await answer.arrayBuffer())
}

/** Made items by language and pseudo file name. */
const made = new Map<string, Promise<BuiltInItem>>()

function styleBytes(b: BuiltinStyle, name: string): Uint8Array {
  const scene = new Scene()
  try {
    const settings = { ...writeStyle(builtinSettings(b)), origin: `${BUILT_IN_PREFIX}${b.id}` }
    scratchEdit(scene, { method: 'add_style', name, settings_json: JSON.stringify(settings) })
    const [{ id }] = (JSON.parse(scene.styles_json()) as { styles: { id: number }[] }).styles
    return scene.extract_style_item(id, JSON.stringify({ id: `${STYLE}${b.id}`, name, category: 'style' }))
  } finally {
    scene.free()
  }
}

async function make(fileName: string, i18n: I18n): Promise<BuiltInItem | null> {
  let bytes: Uint8Array | null = null
  if (fileName.startsWith(STYLE)) {
    const b = builtinStyle(fileName.slice(STYLE.length))
    if (b === null) return null
    await loadKernel()
    bytes = styleBytes(b, i18n._(b.name))
  } else if (fileName.startsWith(MATERIAL)) {
    const m = STARTER_MATERIALS.find((x) => x.key === fileName.slice(MATERIAL.length))
    if (m === undefined) return null
    const [picture] = await Promise.all([m.picture === true ? pictureBytes(m.key) : null, loadKernel()])
    bytes = buildStarterItem(() => new Scene(), i18n, m, picture)
  }
  if (bytes === null) return null
  const summary = await readItemSummary(bytes)
  return { item: buildLibraryItem({ fileName, size: bytes.length, mtimeMs: 0 }, summary, fileName), bytes }
}

/** The built-in material or style with this pseudo file name, or null. */
export function builtInItem(fileName: string, i18n: I18n): Promise<BuiltInItem | null> {
  const key = `${i18n.locale}|${fileName}`
  const have = made.get(key)
  if (have !== undefined) return have
  const item = make(fileName, i18n).then((m) => {
    if (m === null) throw new Error('no such built-in item')
    return m
  })
  made.set(key, item)
  item.catch(() => made.delete(key))
  return item.catch(() => null)
}

/** The pseudo file names of all built-in styles and materials, without the
 *  materials whose library id is among `have`: an earlier release wrote them
 *  into the folder, and they are not listed twice. */
export function builtInNames(have: ReadonlySet<string>): string[] {
  return [
    ...STARTER_MATERIALS.filter((m) => !have.has(starterId(m.key))).map((m) => `${MATERIAL}${m.key}`),
    ...BUILTIN_STYLES.map((s) => `${STYLE}${s.id}`),
  ]
}
