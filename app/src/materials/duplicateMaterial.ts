/**
 * A copy of a palette material, with everything it carries: picture, tile
 * size, opacity, surface factors and maps. It travels as a Library item
 * does, through a scene of its own where it takes its new name: a palette
 * keeps two materials apart by any difference, the name included.
 */
import { Scene } from '../wasm/pkg/wasm_api.js'
import { scratchEdit } from '../wasm/scratchScene'

export function duplicateMaterial(scene: Scene, id: bigint, name: string): bigint {
  const scratch = new Scene()
  try {
    scratchEdit(scratch, { method: 'insert_item_palette', bytes: [...scene.extract_material_item(id)] })
    const [copy] = scratch.material_ids()
    scratchEdit(scratch, { method: 'set_material_name', material: Number(copy), name })
    return scene.insert_item_palette(scratch.extract_material_item(copy))[0]
  } finally {
    scratch.free()
  }
}
