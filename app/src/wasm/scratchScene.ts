/**
 * scratchScene — edits in a scene of its own, beside the open document.
 *
 * The kernel records the calls of every scene of the page into one stream,
 * the one a bug report carries and a crash is reproduced from
 * (docs/dev/DIAGNOSTICS.md). A scratch scene, made to build or read a Library
 * item, must not write there: the report would grow by every picture, and
 * would no longer replay into the document it came from. A replayed call is
 * not recorded, so a scratch scene takes its edits as one.
 */

/** `RECORDING_FORMAT_VERSION` of `crates/wasm-api/src/recording.rs`. */
const VERSION = 2

/** One call as the recording spells it (`RecordedCall`). */
export type ScratchCall =
  | { method: 'add_style'; name: string; settings_json: string }
  | { method: 'insert_style_item'; bytes: number[] }
  | { method: 'add_material'; name: string; r: number; g: number; b: number; a: number }
  | { method: 'add_texture_material'; name: string; r: number; g: number; b: number; a: number; image: number[]; format: number; world_w: number; world_h: number }
  | { method: 'set_material_pbr'; material: number; metallic: number; roughness: number }
  | { method: 'insert_item_palette'; bytes: number[] }
  | { method: 'set_material_name'; material: number; name: string }

/** Make `calls` in `scene`, unrecorded. */
export function scratchEdit(scene: { replay(json: string): bigint }, ...calls: ScratchCall[]): void {
  scene.replay(JSON.stringify({ version: VERSION, calls, golden_hash: 0 }))
}
