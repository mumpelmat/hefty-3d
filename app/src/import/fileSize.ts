/**
 * fileSize — how large an imported file is, and what its numbers would mean
 * in another unit.
 *
 * Every size is in meters. A file that records its unit is read in it; one
 * whose numbers were meant in another unit is scaled by the ratio of the two.
 */
import type { V3 } from '../viewport/geoHelpers'
import { formatLengthIn, getLengthSystem, getLengthUnit } from '../settings/units'

/** Meters per unit of a COLLADA file (`<unit meter="…">`, its first 64 KB);
 *  a file that names none is in meters. */
export function colladaUnit(bytes: Uint8Array): number {
  const head = new TextDecoder().decode(bytes.subarray(0, 65536))
  const meter = Number(/<unit\b[^>]*\bmeter\s*=\s*["']([^"']+)["']/.exec(head)?.[1])
  return Number.isFinite(meter) && meter > 0 ? meter : 1
}

/** The unit a file without one of its own to tell (`.skp`, `.hew`: always
 *  real sizes) is compared in: millimeters for a thing under a meter, whose
 *  numbers can only have been meant larger, meters otherwise. */
export function comparedUnit(size: V3): number {
  return Math.max(...size) < 1 ? 0.001 : 1
}

/** The extent of an STL file in the file's own numbers, read without the
 *  kernel; null when it holds no triangles this can read. */
export function stlExtent(bytes: Uint8Array): V3 | null {
  const lo: V3 = [Infinity, Infinity, Infinity]
  const hi: V3 = [-Infinity, -Infinity, -Infinity]
  const take = (x: number, y: number, z: number) => {
    const p = [x, y, z]
    if (!p.every(Number.isFinite)) return
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i])
      hi[i] = Math.max(hi[i], p[i])
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const triangles = bytes.length >= 84 ? view.getUint32(80, true) : -1
  // A binary file's length follows from its count, whatever its header says.
  if (triangles >= 0 && bytes.length >= 84 + triangles * 50 && triangles > 0) {
    for (let t = 0; t < triangles; t++) {
      for (let v = 0; v < 3; v++) {
        const at = 84 + t * 50 + 12 + v * 12
        take(view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true))
      }
    }
  } else {
    const text = new TextDecoder().decode(bytes)
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) take(Number(m[1]), Number(m[2]), Number(m[3]))
  }
  return lo[0] <= hi[0] ? [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] : null
}

/** `size` as "12.40 m × 8.10 m × 3.00 m". In a metric document the unit
 *  follows the size, so a part a thousand times too small does not read as
 *  zero meters. */
export function sizeText(size: V3): string {
  const largest = Math.max(...size)
  const metric = getLengthSystem() === 'metric'
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- length format identifiers
  const format = !metric ? getLengthUnit() : largest >= 1 ? 'm' : 'mm'
  return size.map((v) => formatLengthIn(v, format)).join(' × ')
}
