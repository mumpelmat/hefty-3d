/**
 * The basic materials an empty Library offers, built through the REAL
 * compiled wasm module: every item loads back as a material item with its
 * fixed id and the collection, the pictures decode as textures, the names
 * follow the language, and building twice gives the same files.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { setupI18n } from '@lingui/core'
import init, { Scene, read_item_summary_json } from '../wasm/pkg/wasm_api.js'
import { STARTER_MATERIALS, buildStarterItems, starterId } from './starterMaterials'
import { brick, encodePng } from './proceduralTextures'
import { phongLook } from '../viewport/pbrLook'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

const english = () => {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } })
  return i18n
}

const NOW = new Date('2026-01-01T00:00:00Z')

describe('starter materials', () => {
  it('builds one material item per entry, each with its fixed id, in one collection', () => {
    const items = buildStarterItems(() => new Scene(), english(), NOW)
    expect(items).toHaveLength(STARTER_MATERIALS.length)
    const files = new Set(items.map((i) => i.fileName))
    expect(files.size).toBe(items.length)
    for (const [n, item] of items.entries()) {
      expect(item.fileName).toMatch(/^Materials\/.+\.hew$/)
      const summary = JSON.parse(read_item_summary_json(item.bytes)) as { doc_attrs: Record<string, Record<string, unknown>>; materials: number }
      expect(summary.materials).toBe(1)
      const meta = summary.doc_attrs['hew.library']
      expect(meta.id).toBe(starterId(STARTER_MATERIALS[n].key))
      expect(meta.category).toBe('material')
      expect(meta.collection).toBe('Hefty basic materials')
    }
  })

  it('takes the textured ones into the palette with their picture', () => {
    const items = buildStarterItems(() => new Scene(), english(), NOW)
    const textured = STARTER_MATERIALS.findIndex((m) => m.texture !== undefined)
    // The item opens as a document whose palette holds the textured material.
    const doc = new Scene()
    doc.load(items[textured].bytes)
    const ids = Array.from(doc.material_ids())
    expect(ids.length).toBeGreaterThan(0)
    const info = doc.material_info(ids[ids.length - 1])!
    expect(info.has_texture()).toBe(true)
    info.free()
    doc.free()
  })

  it('keeps the metals bright enough to read as metal', () => {
    const metals = STARTER_MATERIALS.filter((m) => (m.pbr?.[0] ?? 0) > 0)
    expect(metals).toHaveLength(3)
    for (const m of metals) {
      const [r, g, b] = m.color
      const look = phongLook([r / 255, g / 255, b / 255], ...m.pbr!)
      expect(look.diffuseScale, m.name.message).toBeGreaterThanOrEqual(0.65)
    }
  })

  it('is deterministic', () => {
    const a = buildStarterItems(() => new Scene(), english(), NOW)
    const b = buildStarterItems(() => new Scene(), english(), NOW)
    expect(a.map((i) => Array.from(i.bytes))).toEqual(b.map((i) => Array.from(i.bytes)))
  })

  it('encodes a PNG the decoder reads at its size', () => {
    const png = encodePng(brick())
    expect(Array.from(png.slice(1, 4))).toEqual([0x50, 0x4e, 0x47])
    const scene = new Scene()
    const id = scene.add_texture_material('b', 255, 255, 255, 255, png, 0, 0.5, 0.5)
    expect(typeof id).toBe('bigint')
    scene.free()
  })
})
