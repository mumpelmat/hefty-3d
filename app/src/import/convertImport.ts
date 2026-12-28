/**
 * convertImport — reads a picked file, in a scene of its own, into the `.hew`
 * bytes that `Scene.insert_as_one` brings into the open model.
 *
 * Runs in `convertWorker.ts`, whose kernel is a second instance of the module:
 * the file's memory goes with the worker, the page stays live meanwhile, and
 * the calls made here never reach the open document's session recording. No
 * DOM and no React in this file's graph.
 */
import type { ImageEntry, ImportReport } from '../io/fileHost'

export interface ConvertRequest {
  kind: 'hew' | 'skp' | 'dae' | 'gltf' | 'stl'
  bytes: Uint8Array
  images: Record<string, ImageEntry> | null
  /** Meters per STL unit; ignored for the other kinds. */
  unitScale: number
  /** Names an STL's objects, which carry no name. */
  name: string
}

/** The placement ghost's buffers (`item_ghost_mesh`). */
export interface GhostBuffers {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  edges: Float32Array
}

export interface Converted {
  /** The file as a `.hew`. */
  bytes: Uint8Array
  /** Null for a `.hew`, which needs no conversion. */
  report: ImportReport | null
  /** Null above `GHOST_TRIANGLES`: placed without a preview. */
  ghost: GhostBuffers | null
  bboxMin: [number, number, number]
  bboxMax: [number, number, number]
  /** Whether the file holds anything to place. */
  empty: boolean
  /** What the file holds that belongs to a whole document, not to a part. */
  scenes: number
  sectionPlanes: number
}

/** The most triangles a ghost that follows the pointer is drawn with. */
export const GHOST_TRIANGLES = 2_000_000

/** The part of the kernel module this uses. */
export interface ConvertKernel {
  Scene: new () => {
    load(bytes: Uint8Array): void
    import_as_document(kind: string, bytes: Uint8Array, images: unknown, unitScale: number, name?: string): unknown
    save(): Uint8Array
    scenes_json(): string
    section_planes_json(): string
    top_level_nodes(): { free(): void }[]
    sketch_ids(): BigUint64Array
    free(): void
  }
  item_ghost_mesh(bytes: Uint8Array): {
    positions(): Float32Array
    normals(): Float32Array
    indices(): Uint32Array
    edge_positions(): Float32Array
    bbox(): Float64Array | number[]
    free(): void
  }
}

const count = (json: string): number => {
  const list: unknown = JSON.parse(json)
  return Array.isArray(list) ? list.length : 0
}

export function convertImport(kernel: ConvertKernel, req: ConvertRequest): Converted {
  const scene = new kernel.Scene()
  let bytes = req.bytes
  let report: ImportReport | null = null
  let scenes: number
  let sectionPlanes: number
  let empty: boolean
  try {
    if (req.kind === 'hew') {
      scene.load(req.bytes)
    } else {
      report = scene.import_as_document(req.kind, req.bytes, req.images, req.unitScale, req.name) as ImportReport
      bytes = scene.save()
    }
    scenes = count(scene.scenes_json())
    sectionPlanes = count(scene.section_planes_json())
    const roots = scene.top_level_nodes()
    empty = roots.length === 0 && scene.sketch_ids().length === 0
    for (const n of roots) n.free()
  } finally {
    scene.free()
  }
  const mesh = kernel.item_ghost_mesh(bytes)
  try {
    const b = mesh.bbox()
    const indices = mesh.indices()
    return {
      bytes,
      report,
      ghost:
        indices.length / 3 > GHOST_TRIANGLES
          ? null
          : { positions: mesh.positions(), normals: mesh.normals(), indices, edges: mesh.edge_positions() },
      bboxMin: [b[0], b[1], b[2]],
      bboxMax: [b[3], b[4], b[5]],
      empty,
      scenes,
      sectionPlanes,
    }
  } finally {
    mesh.free()
  }
}
