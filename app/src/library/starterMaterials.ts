/**
 * starterMaterials — the materials that come with the app: plain colors,
 * glass, metals and ones with a picture. The pictures are drawn by
 * `tools/materials/built_in.py` from its recipes, by the key of the material. The
 * Library lists them as built-in items (`builtInItems.ts`), the same bytes
 * Save to Library writes (`extract_material_item`), named in the language
 * the app is in.
 *
 * Each has a fixed id: releases before 1.7.0 wrote them into the Library
 * folder, and by it such a file is known.
 */

import { msg } from '@lingui/core/macro'
import type { I18n, MessageDescriptor } from '@lingui/core'
import { scratchEdit } from '../wasm/scratchScene'
import sizes from './pictures/sizes.json'

/** The slice of the wasm Scene that builds the items. */
export interface StarterScene {
  replay(json: string): bigint
  material_ids(): BigUint64Array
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
  /** Drawn with the picture of its key, `pictures/<key>.jpg`. */
  picture?: true
}

const COLORS = msg`Colors`
const LACQUER = msg`Lacquer`
const GLASS = msg`Glass`
const METAL = msg`Metal`
const WOOD = msg`Wood`
const STONE = msg`Stone and tiles`
const ROOF = msg({ message: 'Roof', context: 'materials' })
const FABRIC = msg`Fabric`
const GROUND = msg`Outdoors`
const SKIN = msg({ message: 'Skin', context: 'materials' })
const TINT: [number, number, number] = [255, 255, 255]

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
  { key: '40', group: LACQUER, name: msg`White lacquer`, color: [244, 244, 240], pbr: [0, 0.12] },
  { key: '41', group: LACQUER, name: msg`Cream lacquer`, color: [238, 226, 200], pbr: [0, 0.12] },
  { key: '42', group: LACQUER, name: msg`Red lacquer`, color: [168, 26, 28], pbr: [0, 0.1] },
  { key: '43', group: LACQUER, name: msg`Blue lacquer`, color: [28, 54, 104], pbr: [0, 0.1] },
  { key: '44', group: LACQUER, name: msg`Black lacquer`, color: [24, 24, 26], pbr: [0, 0.06] },
  { key: '10', group: GLASS, name: msg`Clear glass`, color: [200, 225, 235], alpha: 0.3, pbr: [0, 0.05] },
  { key: '11', group: GLASS, name: msg`Tinted glass`, color: [90, 130, 140], alpha: 0.5, pbr: [0, 0.05] },
  { key: '12', group: GLASS, name: msg`Frosted glass`, color: [226, 236, 238], alpha: 0.65, pbr: [0, 0.6] },
  { key: '13', group: GLASS, name: msg`Green glass`, color: [96, 156, 118], alpha: 0.45, pbr: [0, 0.05] },
  { key: '14', group: GLASS, name: msg`Mirror`, color: [242, 244, 245], pbr: [1, 0] },
  { key: '15', group: GLASS, name: msg`Water`, color: [70, 128, 146], alpha: 0.55, pbr: [0, 0.03] },
  { key: '20', group: METAL, name: msg`Stainless steel`, color: [224, 226, 228], pbr: [1, 0.35] },
  { key: '28', group: METAL, name: msg`Brushed steel`, color: TINT, pbr: [1, 0.4], picture: true },
  { key: '21', group: METAL, name: msg`Aluminium`, color: [236, 238, 240], pbr: [1, 0.45] },
  { key: '23', group: METAL, name: msg`Chrome`, color: [232, 235, 238], pbr: [1, 0.04] },
  { key: '22', group: METAL, name: msg`Copper`, color: [207, 132, 85], pbr: [1, 0.3] },
  { key: '25', group: METAL, name: msg`Brass`, color: [211, 171, 92], pbr: [1, 0.3] },
  { key: '24', group: METAL, name: msg`Gold`, color: [230, 184, 92], pbr: [1, 0.18] },
  { key: '26', group: METAL, name: msg`Bronze`, color: [138, 107, 76], pbr: [1, 0.45] },
  { key: '27', group: METAL, name: msg`Raw steel`, color: [143, 146, 148], pbr: [1, 0.6] },
  { key: '2a', group: METAL, name: msg`Powder coat`, color: [58, 63, 67], pbr: [0, 0.65] },
  { key: '2b', group: METAL, name: msg`Corrugated sheet`, color: TINT, pbr: [1, 0.5], picture: true },
  { key: '29', group: METAL, name: msg`Weathering steel`, color: TINT, picture: true },
  { key: '32', group: WOOD, name: msg`Oak`, color: TINT, picture: true },
  { key: '53', group: WOOD, name: msg`Smoked oak`, color: TINT, picture: true },
  { key: '50', group: WOOD, name: msg`Maple`, color: TINT, picture: true },
  { key: '51', group: WOOD, name: msg`Beech`, color: TINT, picture: true },
  { key: '52', group: WOOD, name: msg`Pine`, color: TINT, picture: true },
  { key: '54', group: WOOD, name: msg`Walnut`, color: TINT, picture: true },
  { key: '33', group: WOOD, name: msg`Floor planks`, color: TINT, pbr: [0, 0.5], picture: true },
  { key: '57', group: WOOD, name: msg`Herringbone parquet`, color: TINT, pbr: [0, 0.45], picture: true },
  { key: '58', group: WOOD, name: msg`Dark parquet`, color: TINT, pbr: [0, 0.4], picture: true },
  { key: '59', group: WOOD, name: msg`White planks`, color: TINT, pbr: [0, 0.55], picture: true },
  { key: '55', group: WOOD, name: msg`Larch boards`, color: TINT, picture: true },
  { key: '56', group: WOOD, name: msg`Weathered boards`, color: TINT, picture: true },
  { key: '30', group: STONE, name: msg`Brick`, color: TINT, picture: true },
  { key: '60', group: STONE, name: msg`Yellow brick`, color: TINT, picture: true },
  { key: '61', group: STONE, name: msg`White brick`, color: TINT, picture: true },
  { key: '31', group: STONE, name: msg`Ceramic tiles`, color: TINT, pbr: [0, 0.12], picture: true },
  { key: '62', group: STONE, name: msg`Metro tiles`, color: TINT, pbr: [0, 0.12], picture: true },
  { key: '63', group: STONE, name: msg`Porcelain tiles`, color: TINT, pbr: [0, 0.5], picture: true },
  { key: '64', group: STONE, name: msg`Dark floor tiles`, color: TINT, pbr: [0, 0.3], picture: true },
  { key: '65', group: STONE, name: msg`Terracotta tiles`, color: TINT, picture: true },
  { key: '66', group: STONE, name: msg`White marble`, color: TINT, pbr: [0, 0.1], picture: true },
  { key: '67', group: STONE, name: msg`Black marble`, color: TINT, pbr: [0, 0.08], picture: true },
  { key: '68', group: STONE, name: msg`Terrazzo`, color: TINT, pbr: [0, 0.2], picture: true },
  { key: '69', group: STONE, name: msg`Slate`, color: TINT, picture: true },
  { key: '6a', group: STONE, name: msg`Sandstone blocks`, color: TINT, picture: true },
  { key: '34', group: STONE, name: msg`Concrete`, color: TINT, picture: true },
  { key: '6b', group: STONE, name: msg`Exposed concrete`, color: TINT, picture: true },
  { key: '6c', group: STONE, name: msg`Plaster`, color: TINT, picture: true },
  { key: '6d', group: ROOF, name: msg`Roof tiles`, color: TINT, picture: true },
  { key: '90', group: ROOF, name: msg`Beaver-tail tiles`, color: TINT, picture: true },
  { key: '91', group: ROOF, name: msg`Pantiles`, color: TINT, picture: true },
  { key: '92', group: ROOF, name: msg`Anthracite roof tiles`, color: TINT, pbr: [0, 0.55], picture: true },
  { key: '93', group: ROOF, name: msg`Slate roofing`, color: TINT, pbr: [0, 0.7], picture: true },
  { key: '94', group: ROOF, name: msg`Wood shingles`, color: TINT, picture: true },
  { key: '95', group: ROOF, name: msg`Thatch`, color: TINT, picture: true },
  { key: '96', group: ROOF, name: msg`Standing seam, zinc`, color: TINT, pbr: [1, 0.6], picture: true },
  { key: '97', group: ROOF, name: msg`Standing seam, copper`, color: TINT, pbr: [1, 0.45], picture: true },
  { key: '98', group: ROOF, name: msg`Bitumen sheeting`, color: TINT, picture: true },
  { key: '99', group: ROOF, name: msg`Green roof`, color: TINT, picture: true },
  { key: '70', group: FABRIC, name: msg`Linen`, color: TINT, picture: true },
  { key: '73', group: FABRIC, name: msg`Blue fabric`, color: TINT, picture: true },
  { key: '71', group: FABRIC, name: msg`Gray felt`, color: TINT, picture: true },
  { key: '72', group: FABRIC, name: msg`Leather`, color: TINT, pbr: [0, 0.5], picture: true },
  { key: '35', group: GROUND, name: msg`Grass`, color: TINT, picture: true },
  { key: '80', group: GROUND, name: msg`Gravel`, color: TINT, picture: true },
  { key: '81', group: GROUND, name: msg({ message: 'Sand', context: 'ground' }), color: TINT, picture: true },
  { key: '82', group: GROUND, name: msg`Soil`, color: TINT, picture: true },
  { key: '83', group: GROUND, name: msg`Paving stones`, color: TINT, picture: true },
  { key: '84', group: GROUND, name: msg`Asphalt`, color: TINT, picture: true },
  { key: 'b0', group: GROUND, name: msg`Mud`, color: TINT, pbr: [0, 0.6], picture: true },
  { key: 'b1', group: GROUND, name: msg`Cracked earth`, color: TINT, picture: true },
  { key: 'b2', group: GROUND, name: msg`Stony soil`, color: TINT, picture: true },
  { key: 'b3', group: GROUND, name: msg`Fallen leaves`, color: TINT, picture: true },
  { key: 'b6', group: GROUND, name: msg`Moss`, color: TINT, picture: true },
  { key: 'b4', group: GROUND, name: msg`Dirty concrete`, color: TINT, picture: true },
  { key: 'b5', group: GROUND, name: msg`Rust`, color: TINT, picture: true },
  { key: 'a0', group: SKIN, name: msg`Skin tone 1`, color: [246, 222, 204] },
  { key: 'a1', group: SKIN, name: msg`Skin tone 2`, color: [238, 204, 180] },
  { key: 'a2', group: SKIN, name: msg`Skin tone 3`, color: [226, 184, 152] },
  { key: 'a3', group: SKIN, name: msg`Skin tone 4`, color: [206, 158, 122] },
  { key: 'a4', group: SKIN, name: msg`Skin tone 5`, color: [180, 128, 92] },
  { key: 'a5', group: SKIN, name: msg`Skin tone 6`, color: [146, 98, 68] },
  { key: 'a6', group: SKIN, name: msg`Skin tone 7`, color: [108, 70, 48] },
  { key: 'a7', group: SKIN, name: msg`Skin tone 8`, color: [72, 47, 35] },
]

/** A starter material's fixed library id. */
export function starterId(key: string): string {
  return `5e${key}e700-0000-4000-8000-000000000${key.padStart(3, '0')}`
}

const JPEG = 1

/** What the picture of a material covers, across and up, in meters. */
export function pictureSize(key: string): [number, number] {
  const [w, h] = (sizes as unknown as Record<string, [number, number]>)[key]
  return [w, h]
}

/**
 * The Library item of one material, built in a scratch scene from `newScene`
 * (freed after) and named in `i18n`'s language. `picture` are the bytes of its
 * picture, when it has one. Pure apart from that scene:
 * no I/O, and the same bytes every time.
 */
export function buildStarterItem(newScene: () => StarterScene, i18n: I18n, m: StarterMaterial, picture: Uint8Array | null = null): Uint8Array {
  const scene = newScene()
  try {
    const name = i18n._(m.name)
    const [r, g, b] = m.color
    const a = Math.round((m.alpha ?? 1) * 255)
    if (m.picture === true && picture === null) throw new Error(`no picture for the material ${m.key}`)
    const [world_w, world_h] = m.picture === true ? pictureSize(m.key) : [0, 0]
    scratchEdit(scene, m.picture === true && picture !== null
      ? { method: 'add_texture_material', name, r, g, b, a, image: Array.from(picture), format: JPEG, world_w, world_h }
      : { method: 'add_material', name, r, g, b, a })
    const id = scene.material_ids()[0]
    if (m.pbr !== undefined) scratchEdit(scene, { method: 'set_material_pbr', material: Number(id), metallic: m.pbr[0], roughness: m.pbr[1] })
    return scene.extract_material_item(id, JSON.stringify({ id: starterId(m.key), name, category: 'material', collection: i18n._(m.group) }))
  } finally {
    scene.free()
  }
}
