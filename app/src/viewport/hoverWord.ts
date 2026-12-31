/**
 * What the cursor chip calls the thing a click right now takes
 * (`Tool.hoverTarget`). The words are the ones a person sees elsewhere for
 * the same thing: a linked copy is the Object or Group it wraps, never a
 * component.
 */
import { linkedSetKind, type SelItem } from '../panels/treeModel'
import type { HoverWord } from '../tools/types'

export interface HoverWordScene {
  is_linked?(instance: bigint): boolean
  instance_def(instance: bigint): bigint | undefined
  component_has_nested_members?(def: bigint): boolean
}

export function hoverWordOf(scene: HoverWordScene, item: SelItem): HoverWord {
  switch (item.kind) {
    case 'draft-edge':
    case 'draft-curve':
    case 'solid-edge': return 'line'
    // A click on a fill takes the drawn shape it fills.
    case 'draft-region':
    case 'draft-island':
    case 'solid-face': return 'face'
    case 'sketch': return 'sketch'
    case 'group': return 'group'
    case 'object': return 'object'
    case 'instance': {
      if (scene.is_linked?.(item.id) !== true) return 'component'
      const def = scene.instance_def(item.id)
      return def === undefined ? 'object' : linkedSetKind(scene, def)
    }
    case 'guide': return 'guide'
    case 'annotation': return 'annotation'
    case 'section': return 'section'
  }
}
