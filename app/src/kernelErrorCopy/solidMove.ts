/**
 * Plain-language copy for the kernel refusals of moving a solid's corners
 * and edges (Move and Edit Vertex on a solid). The tool shows it red before
 * the click; API callers get it as the error text.
 * Spread into `DESCRIPTIONS` by `kernelErrors.ts`.
 */

import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'

export const SOLID_MOVE_ERRORS: Record<string, MessageDescriptor> = {
  SolidMoveSelfIntersects: msg`Moving this corner here would make the solid pass through itself. Move it less far.`,
}
