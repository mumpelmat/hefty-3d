/** Where and how large a converted file stands under the pointer. */
import type { LibraryPlacement } from '../tools/LibraryPlaceTool'
import type { V3 } from '../viewport/geoHelpers'
import type { Converted } from './convertImport'

/** The affine that leaves a file where its own coordinates put it. */
export function scaledInPlace(scale: number): Float64Array {
  return new Float64Array([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0])
}

/** The point of the file that follows the pointer: its origin when that lies
 *  in or right beside the model, else the middle of the model's underside, so
 *  a model drawn far from its origin still hangs on the pointer. */
export function importAnchor(min: V3, max: V3): V3 {
  const reach = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2
  const near = [0, 1, 2].every((i) => min[i] - reach <= 0 && max[i] + reach >= 0)
  return near ? [0, 0, 0] : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]]
}

/** What the placement tool needs of a file `scale` times its own size. */
export function importPlacement(
  file: Pick<Converted, 'bboxMin' | 'bboxMax'>,
  scale: number,
): Required<Pick<LibraryPlacement, 'orientation' | 'anchor' | 'bboxMin' | 'bboxMax'>> {
  const by = (p: V3): V3 => [p[0] * scale, p[1] * scale, p[2] * scale]
  return {
    orientation: [...scaledInPlace(scale)],
    anchor: importAnchor(file.bboxMin, file.bboxMax),
    bboxMin: by(file.bboxMin),
    bboxMax: by(file.bboxMax),
  }
}
