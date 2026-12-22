/**
 * documentTags.ts — the tags a document has, read from its scene: what the
 * Tags pane lists and what Object Info's tag field offers. Apart from
 * tagModel.ts, whose pure helpers the embeddable viewer also uses.
 */

import type { Scene as WasmScene } from '../wasm/loader'
import { compareNames } from './nameSort'
import { nodeKindToNumber, nodeRefFromJs, type NodeRef } from './treeModel'

/** Every tag path a node of the document carries, node by node, segments
 *  split and trimmed. */
export function taggedNodes(scene: WasmScene): { node: NodeRef; path: string[] }[] {
  const allNodes = [
    ...Array.from(scene.object_ids()).map((id) => ({ kind: 'object' as const, id })),
    ...Array.from(scene.group_ids()).map((id) => ({ kind: 'group' as const, id })),
    ...Array.from(scene.instance_ids()).map((id) => ({ kind: 'instance' as const, id })),
  ]
  const tagged: { node: NodeRef; path: string[] }[] = []
  for (const raw of allNodes) {
    const node = nodeRefFromJs(raw)
    // node_tags returns each tag path joined with "/"; split to recover segments.
    for (const rawTag of scene.node_tags(nodeKindToNumber(node.kind), node.id)) {
      const path = splitTagPath(rawTag)
      if (path.length > 0) tagged.push({ node, path })
    }
  }
  return tagged
}

/** The document's tag registry: known tags, those no node carries included
 *  (an imported .skp layer list survives in full even for empty layers). */
export function registryTagPaths(scene: WasmScene): string[][] {
  return Array.from(scene.tag_meta_paths()).map(splitTagPath).filter((path) => path.length > 0)
}

/** Every tag the document knows, `/`-joined, each once, sorted by name. */
export function knownTags(scene: WasmScene): string[] {
  const paths = [...registryTagPaths(scene), ...taggedNodes(scene).map((t) => t.path)]
  return [...new Set(paths.map((p) => p.join('/')))].sort(compareNames)
}

function splitTagPath(raw: string): string[] {
  return raw.split('/').map((s) => s.trim()).filter((s) => s.length > 0)
}
