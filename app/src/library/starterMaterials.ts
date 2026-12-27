/**
 * starterMaterials — the materials that come with the app: plain colors,
 * glass, metals and pictures drawn in code (proceduralTextures.ts). The
 * Library lists them as built-in items (`builtInItems.ts`), the same bytes
 * Save to Library writes (`extract_material_item`), named in the language
 * the app is in.
 *
 * Each has a fixed id: releases before 1.7.0 wrote them into the Library
 * folder, and by it such a file is known.
 */

import { msg } from '@lingui/core/macro'
import type { I18n, MessageDescriptor } from '@lingui/core'
import { brick, concrete, encodePng, grass, planks, tiles, wood, type RgbImage } from './proceduralTextures'

/** The slice of the wasm Scene that builds the items. */
export interface StarterScene {
  add_material(name: string, r: number, g: number, b: number, a: number): bigint
  add_texture_material(name: string, r: number, g: number, b: number, a: number, image: Uint8Array, format: number, worldW: number, worldH: number): bigint
  set_material_pbr(material: bigint, metallic: number, roughness: number): void
  extract_material_item(material: bigint, metaJson?: string | null): Uint8Array
  free(): void
}

export interface StarterMaterial {
  /** Two hex digits, unique: the item id's leading byte. */
  key: string
  name: MessageDescriptor
  /** The collection it is listed in. */
  group: MessageDescriptor
  color: [number, number, number]
  /** Opacity 0..1 (glass). */
  alpha?: number
  /** Metallic and roughness 0..1. */
  pbr?: [number, number]
  /** A picture and the meters it covers. */
  texture?: { draw: () => RgbImage; size: number }
}

const COLORS = msg`Colors`
const GLASS = msg`Glass`
const METAL = msg`Metal`
const PICTURES = msg`Surfaces`

export const STARTER_MATERIALS: readonly StarterMaterial[] = [
  { key: '01', group: COLORS, name: msg`White`, color: [245, 245, 242] },
  { key: '02', group: COLORS, name: msg`Light gray`, color: [200, 200, 198] },
  { key: '03', group: COLORS, name: msg`Mid gray`, color: [140, 140, 140] },
  { key: '04', group: COLORS, name: msg`Anthracite`, color: [56, 62, 66] },
  { key: '05', group: COLORS, name: msg`Black`, color: [28, 28, 28] },
  { key: '06', group: COLORS, name: msg`Beige`, color: [222, 206, 178] },
  { key: '07', group: COLORS, name: msg`Sand`, color: [194, 178, 128] },
  { key: '08', group: COLORS, name: msg`Terracotta`, color: [190, 98, 66] },
  { key: '09', group: COLORS, name: msg`Red`, color: [190, 40, 40] },
  { key: '0a', group: COLORS, name: msg`Yellow`, color: [235, 190, 40] },
  { key: '0b', group: COLORS, name: msg`Green`, color: [70, 130, 60] },
  { key: '0c', group: COLORS, name: msg`Blue`, color: [50, 90, 160] },
  { key: '0d', group: COLORS, name: msg`Light blue`, color: [150, 190, 225] },
  { key: '10', group: GLASS, name: msg`Clear glass`, color: [200, 225, 235], alpha: 0.3, pbr: [0, 0.05] },
  { key: '11', group: GLASS, name: msg`Tinted glass`, color: [90, 130, 140], alpha: 0.5, pbr: [0, 0.05] },
  { key: '20', group: METAL, name: msg`Stainless steel`, color: [224, 226, 228], pbr: [1, 0.35] },
  { key: '21', group: METAL, name: msg`Aluminium`, color: [236, 238, 240], pbr: [1, 0.45] },
  { key: '22', group: METAL, name: msg`Copper`, color: [207, 132, 85], pbr: [1, 0.3] },
  { key: '30', group: PICTURES, name: msg`Brick`, color: [255, 255, 255], texture: { draw: brick, size: 0.5 } },
  { key: '31', group: PICTURES, name: msg`Ceramic tiles`, color: [255, 255, 255], texture: { draw: tiles, size: 0.6 } },
  { key: '32', group: PICTURES, name: msg`Oak`, color: [255, 255, 255], texture: { draw: wood, size: 0.5 } },
  { key: '33', group: PICTURES, name: msg`Floor planks`, color: [255, 255, 255], texture: { draw: planks, size: 0.8 } },
  { key: '34', group: PICTURES, name: msg`Concrete`, color: [255, 255, 255], texture: { draw: concrete, size: 1 } },
  { key: '35', group: PICTURES, name: msg`Grass`, color: [255, 255, 255], texture: { draw: grass, size: 1 } },
]

/** A starter material's fixed library id. */
export function starterId(key: string): string {
  return `5e${key}e700-0000-4000-8000-000000000${key.padStart(3, '0')}`
}

const PNG = 0

/**
 * The Library item of one material, built in a scratch scene from `newScene`
 * (freed after) and named in `i18n`'s language. Pure apart from that scene:
 * no I/O, and the same bytes every time.
 */
export function buildStarterItem(newScene: () => StarterScene, i18n: I18n, m: StarterMaterial): Uint8Array {
  const scene = newScene()
  try {
    const name = i18n._(m.name)
    const [r, g, b] = m.color
    const a = Math.round((m.alpha ?? 1) * 255)
    const id = m.texture !== undefined
      ? scene.add_texture_material(name, r, g, b, a, encodePng(m.texture.draw()), PNG, m.texture.size, m.texture.size)
      : scene.add_material(name, r, g, b, a)
    if (m.pbr !== undefined) scene.set_material_pbr(id, m.pbr[0], m.pbr[1])
    return scene.extract_material_item(id, JSON.stringify({ id: starterId(m.key), name, category: 'material', collection: i18n._(m.group) }))
  } finally {
    scene.free()
  }
}
