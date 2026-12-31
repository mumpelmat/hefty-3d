/**
 * What Escape does to the selection. One press undoes one layer, innermost
 * first: the gesture under way, then the selection, then view-only isolation,
 * then one level of the editing context. This module answers the second.
 */

import { nodeEq, type NodeRef } from '../panels/treeModel'

/** The selection as the viewport holds it: nodes by reference, every other
 *  kind (guides, annotations, section planes, …) by count. */
export interface EscapeSelection {
  nodes: readonly NodeRef[]
  others: number
}

/**
 * Whether Escape has a selection to clear. Opening an object for editing
 * leaves that object selected; nobody selected it there, so alone it is no
 * layer of its own and Escape goes straight on to leave the object.
 */
export function escapeClearsSelection(sel: EscapeSelection, openContext: readonly NodeRef[]): boolean {
  if (sel.others > 0) return true
  if (sel.nodes.length === 0) return false
  const open = openContext[openContext.length - 1]
  return !(open !== undefined && sel.nodes.length === 1 && nodeEq(sel.nodes[0], open))
}
