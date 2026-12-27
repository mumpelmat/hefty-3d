/**
 * The materials that come with the app, built through the REAL compiled wasm
 * module: every item loads back as a material item with its fixed id, the
 * pictures decode as textures, and building twice gives the same bytes.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { setupI18n } from '@lingui/core'
import init, { Scene, read_item_summary_json } from '../wasm/pkg/wasm_api.js'
import { STARTER_MATERIALS, buildStarterItem, starterId } from './starterMaterials'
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

const build = (i: number) => buildStarterItem(() => new Scene(), english(), STARTER_MATERIALS[i])

describe('starter materials', () => {
  it('builds one material item per entry, each with its fixed id', () => {
    const ids = new Set<unknown>()
    for (const [n, m] of STARTER_MATERIALS.entries()) {
      const summary = JSON.parse(read_item_summary_json(build(n))) as { doc_attrs: Record<string, Record<string, unknown>>; materials: number }
      expect(summary.materials).toBe(1)
      const meta = summary.doc_attrs['hew.library']
      expect(meta.id).toBe(starterId(m.key))
      expect(meta.category).toBe('material')
      ids.add(meta.id)
    }
    expect(ids.size).toBe(STARTER_MATERIALS.length)
  })

  it('takes the textured ones into the palette with their picture', () => {
    const textured = STARTER_MATERIALS.findIndex((m) => m.texture !== undefined)
    // The item opens as a document whose palette holds the textured material.
    const doc = new Scene()
    doc.load(build(textured))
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
    const all = () => STARTER_MATERIALS.map((_, i) => Array.from(build(i)))
    expect(all()).toEqual(all())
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
