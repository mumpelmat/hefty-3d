/**
 * starterMaterials — the basic materials an empty Library offers to add
 * ("Add basic materials"): plain colors, glass, metals and a few pictures
 * drawn in code (proceduralTextures.ts). They become ordinary material items
 * in the Library folder, in one collection, and are then edited, renamed or
 * deleted like any other item. Nothing new is invented: the items are the
 * same bytes Save to Library writes (`extract_material_item`).
 *
 * Each item has a fixed id, so adding the set again writes the same files
 * (it never doubles), and the names are written in the language Hew is in
 * when they are added.
 */

import { msg } from '@lingui/core/macro'
import type { I18n, MessageDescriptor } from '@lingui/core'
import { itemFileName } from './fileNaming'
import { brick, concrete, encodePng, grass, planks, tiles, wood, type RgbImage } from './proceduralTextures'

/** The slice of the wasm Scene that builds the items. */
export interface StarterScene {
  add_material(name: string, r: number, g: number, b: number, a: number): bigint
  add_texture_material(name: string, r: number, g: number, b: number, a: number, image: Uint8Array, format: number, worldW: number, worldH: number): bigint
  set_material_pbr(material: bigint, metallic: number, roughness: number): void
  extract_material_item(material: bigint, metaJson?: string | null): Uint8Array
  free(): void
}

interface StarterMaterial {
  /** Two hex digits, unique: the item id's leading byte (and so its file name). */
  key: string
  name: MessageDescriptor
  color: [number, number, number]
  /** Opacity 0..1 (glass). */
  alpha?: number
  /** Metallic and roughness 0..1. The viewport has no reflections and takes
   *  diffuse light away as metallic rises (viewport/pbrLook.ts), so a metal
   *  stays at 0.2 to 0.4: at 1 it draws far too dark. */
  pbr?: [number, number]
  /** A picture and the meters it covers. */
  texture?: { draw: () => RgbImage; size: number }
}

/** The collection the set lands in. */
export const STARTER_COLLECTION = msg`Hefty basic materials`

export const STARTER_MATERIALS: readonly StarterMaterial[] = [
  { key: '01', name: msg`White`, color: [245, 245, 242] },
  { key: '02', name: msg`Light gray`, color: [200, 200, 198] },
  { key: '03', name: msg`Mid gray`, color: [140, 140, 140] },
  { key: '04', name: msg`Anthracite`, color: [56, 62, 66] },
  { key: '05', name: msg`Black`, color: [28, 28, 28] },
  { key: '06', name: msg`Beige`, color: [222, 206, 178] },
  { key: '07', name: msg`Sand`, color: [194, 178, 128] },
  { key: '08', name: msg`Terracotta`, color: [190, 98, 66] },
  { key: '09', name: msg`Red`, color: [190, 40, 40] },
  { key: '0a', name: msg`Yellow`, color: [235, 190, 40] },
  { key: '0b', name: msg`Green`, color: [70, 130, 60] },
  { key: '0c', name: msg`Blue`, color: [50, 90, 160] },
  { key: '0d', name: msg`Light blue`, color: [150, 190, 225] },
  { key: '10', name: msg`Clear glass`, color: [200, 225, 235], alpha: 0.3 },
  { key: '11', name: msg`Tinted glass`, color: [90, 130, 140], alpha: 0.5 },
  { key: '20', name: msg`Stainless steel`, color: [201, 203, 205], pbr: [0.3, 0.35] },
  { key: '21', name: msg`Aluminium`, color: [212, 214, 216], pbr: [0.25, 0.45] },
  { key: '22', name: msg`Copper`, color: [207, 132, 85], pbr: [0.3, 0.35] },
  { key: '30', name: msg`Brick`, color: [255, 255, 255], texture: { draw: brick, size: 0.5 } },
  { key: '31', name: msg`Ceramic tiles`, color: [255, 255, 255], texture: { draw: tiles, size: 0.6 } },
  { key: '32', name: msg`Oak`, color: [255, 255, 255], texture: { draw: wood, size: 0.5 } },
  { key: '33', name: msg`Floor planks`, color: [255, 255, 255], texture: { draw: planks, size: 0.8 } },
  { key: '34', name: msg`Concrete`, color: [255, 255, 255], texture: { draw: concrete, size: 1 } },
  { key: '35', name: msg`Grass`, color: [255, 255, 255], texture: { draw: grass, size: 1 } },
]

/** A starter material's fixed library id. */
export function starterId(key: string): string {
  return `5e${key}e700-0000-4000-8000-000000000${key.padStart(3, '0')}`
}

/** One file to write into the Library folder. */
export interface StarterItem {
  fileName: string
  bytes: Uint8Array
}

const PNG = 0

/**
 * Build the starter items in a scratch scene from `newScene` (freed after),
 * named in `i18n`'s language. Pure apart from that scene: no I/O.
 */
export function buildStarterItems(newScene: () => StarterScene, i18n: I18n, now: Date = new Date()): StarterItem[] {
  const scene = newScene()
  try {
    const collection = i18n._(STARTER_COLLECTION)
    return STARTER_MATERIALS.map((m) => {
      const name = i18n._(m.name)
      const [r, g, b] = m.color
      const a = Math.round((m.alpha ?? 1) * 255)
      const id = m.texture !== undefined
        ? scene.add_texture_material(name, r, g, b, a, encodePng(m.texture.draw()), PNG, m.texture.size, m.texture.size)
        : scene.add_material(name, r, g, b, a)
      if (m.pbr !== undefined) scene.set_material_pbr(id, m.pbr[0], m.pbr[1])
      const libraryId = starterId(m.key)
      const meta = { id: libraryId, name, category: 'material', collection, savedAt: now.toISOString() }
      return {
        fileName: itemFileName(name, libraryId, 'material'),
        bytes: scene.extract_material_item(id, JSON.stringify(meta)),
      }
    })
  } finally {
    scene.free()
  }
}
