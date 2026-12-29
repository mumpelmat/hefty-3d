/**
 * The materials that come with the app, built through the REAL compiled wasm
 * module: every item loads back as a material item with its fixed id, the
 * pictures decode as textures, and building twice gives the same bytes.
 */

import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { setupI18n } from '@lingui/core'
import init, { Scene, read_item_summary_json } from '../wasm/pkg/wasm_api.js'
import { STARTER_MATERIALS, buildStarterItem, pictureSize, starterId } from './starterMaterials'
import { scratchEdit } from '../wasm/scratchScene'
import { phongLook } from '../viewport/pbrLook'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
  for (const m of STARTER_MATERIALS) if (m.picture === true) pictures.set(m.key, new Uint8Array(await readFile(resolve(__dirname, `pictures/${m.key}.jpg`))))
})

const english = () => {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } })
  return i18n
}

const pictures = new Map<string, Uint8Array>()
const build = (i: number) => buildStarterItem(() => new Scene(), english(), STARTER_MATERIALS[i], pictures.get(STARTER_MATERIALS[i].key) ?? null)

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

  it('takes the ones with a picture into the palette at the size the picture covers', () => {
    for (const [i, m] of STARTER_MATERIALS.entries()) {
      if (m.picture !== true) continue
      const doc = new Scene()
      doc.load(build(i))
      const ids = Array.from(doc.material_ids())
      const info = doc.material_info(ids[ids.length - 1])!
      expect(info.has_texture(), m.key).toBe(true)
      expect([info.world_w(), info.world_h()], m.key).toEqual(pictureSize(m.key))
      expect([info.metallic(), info.roughness()].map((n) => Math.round(n * 100) / 100), m.key).toEqual(m.pbr ?? [0, 1])
      info.free()
      doc.free()
    }
  })

  it('every picture is one of a material, and has a size', async () => {
    const files = (await readdir(resolve(__dirname, 'pictures'))).filter((f) => f.endsWith('.jpg')).map((f) => f.replace('.jpg', '')).sort()
    expect(files).toEqual(STARTER_MATERIALS.filter((m) => m.picture === true).map((m) => m.key).sort())
    for (const key of files) expect(Math.min(...pictureSize(key))).toBeGreaterThan(0)
  })

  it('are some of every kind: metals bright enough to read as metal, polished and see-through ones', () => {
    expect(STARTER_MATERIALS.length).toBeGreaterThanOrEqual(60)
    const metals = STARTER_MATERIALS.filter((m) => (m.pbr?.[0] ?? 0) > 0)
    expect(metals.length).toBeGreaterThanOrEqual(10)
    for (const m of metals) {
      const [r, g, b] = m.color
      const look = phongLook([r / 255, g / 255, b / 255], ...m.pbr!)
      expect(look.diffuseScale, m.name.message).toBeGreaterThanOrEqual(0.65)
    }
    expect(STARTER_MATERIALS.filter((m) => m.pbr?.[0] === 0 && m.pbr[1] < 0.3).length).toBeGreaterThanOrEqual(8)
    expect(STARTER_MATERIALS.filter((m) => (m.alpha ?? 1) < 1).length).toBeGreaterThanOrEqual(4)
  })

  it('leaves the recording of the open document alone', () => {
    const doc = new Scene()
    doc.start_recording()
    doc.add_material('Mine', 1, 2, 3, 255)
    const textured = STARTER_MATERIALS.findIndex((m) => m.picture === true && m.pbr !== undefined)
    for (const i of [0, textured]) build(i)
    const scratch = new Scene()
    scratchEdit(scratch, { method: 'add_style', name: 'S', settings_json: '{}' })
    const { styles } = JSON.parse(scratch.styles_json()) as { styles: { id: number; name: string }[] }
    const item = scratch.extract_style_item(styles[0].id, JSON.stringify({ id: 'x', name: 'S', category: 'style' }))
    scratch.free()
    const reader = new Scene()
    scratchEdit(reader, { method: 'insert_style_item', bytes: Array.from(item) })
    expect((JSON.parse(reader.styles_json()) as { styles: { name: string }[] }).styles.map((s) => s.name)).toEqual(['S'])
    reader.free()
    doc.stop_recording()
    const { calls } = JSON.parse(doc.take_recording()) as { calls: { method: string }[] }
    expect(calls.map((c) => c.method)).toEqual(['add_material'])
    doc.free()
  })

  it('is deterministic', () => {
    // Compared as buffers: as arrays of numbers the pictures take seconds.
    const all = () => STARTER_MATERIALS.map((_, i) => build(i))
    const second = all()
    const differ = all().flatMap((bytes, i) => (Buffer.compare(bytes, second[i]) === 0 ? [] : [STARTER_MATERIALS[i].key]))
    expect(differ).toEqual([])
  }, 15_000)
})
