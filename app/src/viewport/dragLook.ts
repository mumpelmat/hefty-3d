/**
 * How a drag looks while it runs. A thing being moved is drawn in full where
 * it is going, and faint where it still stands; a copy leaves the original as
 * it is and is itself half see-through until it lands. Switching between the
 * two mid-gesture (the copy key) switches the look.
 *
 * Read from what the tools already keep, the preview group and the tool's
 * copy state, so no tool knows about it. `sync` runs before each frame and
 * does nothing while nothing changed.
 */
import type * as THREE from 'three'
import { ghostSources, setGhostSolid } from '../tools/transformPreview'
import { collectSessionGhosts } from './siblingPreview'
import type { Lifted } from './SceneRenderer'

/** The tools whose ghost is the thing itself in another place. Flip and Path
 *  Array show results of their own making. */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- tool names are identifiers
const TOOLS = new Set(['Move', 'Rotate', 'Scale'])

interface DraggingTool {
  readonly name: string
  currentCopyState?(): string
}

export class DragLook {
  private ghosts: THREE.Object3D[] = []
  private copying = false

  constructor(
    private readonly preview: THREE.Group,
    private readonly renderer: { setLifted(lifted: Lifted | null): void },
  ) {}

  sync(tool: DraggingTool): void {
    const ghosts = TOOLS.has(tool.name) && this.preview.children.length > 0 ? collectSessionGhosts(this.preview) : []
    const copying = (tool.currentCopyState?.() ?? 'off') !== 'off'
    if (copying === this.copying && ghosts.length === this.ghosts.length && ghosts.every((g, i) => g === this.ghosts[i])) return
    this.ghosts = ghosts
    this.copying = copying
    for (const g of ghosts) setGhostSolid(g, !copying)
    const objects = new Set<bigint>()
    const instances = new Map<bigint, Set<bigint> | null>()
    if (!copying) {
      for (const of of ghosts.flatMap(ghostSources)) {
        if (of.kind === 'object') objects.add(of.id)
        else if (of.member === null) instances.set(of.id, null)
        else if (instances.get(of.id) !== null) instances.set(of.id, new Set([...(instances.get(of.id) ?? []), of.member]))
      }
    }
    this.renderer.setLifted(objects.size + instances.size === 0 ? null : { objects, instances })
  }
}
