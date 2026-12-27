/**
 * tagColors — the colors of a style that colors faces by tag. A tag has no
 * color of its own, so it gets one from its name: the same in every session
 * and every document.
 */

/** Twelve tones a reader can tell apart, light enough to be shaded. */
export const TAG_COLORS: readonly number[] = [
  0xe6a157, 0x7fb3d5, 0x9ccc79, 0xd98880, 0xb39ddb, 0xf2d16b,
  0x76c7b7, 0xd7a6c8, 0xa9b665, 0x8fa8dc, 0xcf9f7a, 0x9fc9d9,
]

/** What carries no tag. */
export const UNTAGGED_COLOR = 0xc9cbcd

export function colorOfTag(path: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < path.length; i++) {
    h ^= path.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return TAG_COLORS[(h >>> 0) % TAG_COLORS.length]
}

/** The slice of the wasm Scene that answers for tags. */
export interface TagScene {
  node_tags(kind: number, id: bigint): string[]
  node_parent(kind: number, id: bigint): bigint | undefined
}

/** The color of a node (0 object, 2 instance): that of its first tag, else
 *  of the first tag on a group around it. */
export function tagColor(scene: TagScene, kind: 0 | 2, id: bigint): number {
  let k: number = kind
  let at = id
  try {
    // A tree of groups is not this deep; a broken one must not hang.
    for (let i = 0; i < 64; i++) {
      const tags = scene.node_tags(k, at)
      if (tags.length > 0) return colorOfTag(tags[0])
      const parent = scene.node_parent(k, at)
      if (parent === undefined) break
      k = 1
      at = parent
    }
  } catch {
    // A node that is gone by now.
  }
  return UNTAGGED_COLOR
}
