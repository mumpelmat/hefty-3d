/**
 * sectionFill — the filled faces of a section cut: the area inside a solid
 * where the plane passes through it, from the segments its triangles leave
 * on the plane.
 *
 * The segments of a watertight solid close into loops, one inside another
 * where it is hollow. They are not chained: the area is swept in bands
 * between the heights of their ends, and in each band every second gap
 * between them lies inside. So a hole stays open whichever way a loop runs.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'

/** Ends closer than this (meters) are at one height. */
const SAME = 1e-7

interface Edge {
  low: number
  high: number
  /** Across at `low`, and how much it changes per unit of height. */
  at: number
  slope: number
}

/**
 * Append the triangles that fill one solid's profile to `out`, nine numbers
 * each. `segments` are `[ax, ay, az, bx, by, bz]` rows on `plane`.
 */
export function fillProfileInto(out: number[], segments: readonly number[], plane: THREE.Plane): void {
  // Work in the two coordinates the plane faces least.
  const n = [plane.normal.x, plane.normal.y, plane.normal.z]
  const size = n.map(Math.abs)
  const k = size[0] > size[1] ? (size[0] > size[2] ? 0 : 2) : size[1] > size[2] ? 1 : 2
  const i = (k + 1) % 3
  const j = (k + 2) % 3
  const edges: Edge[] = []
  const heights: number[] = []
  for (let s = 0; s + 5 < segments.length; s += 6) {
    let [u0, v0, u1, v1] = [segments[s + i], segments[s + j], segments[s + 3 + i], segments[s + 3 + j]]
    if (v0 > v1) [u0, v0, u1, v1] = [u1, v1, u0, v0]
    heights.push(v0, v1)
    // One along the band bounds nothing.
    if (v1 - v0 > SAME) edges.push({ low: v0, high: v1, at: u0, slope: (u1 - u0) / (v1 - v0) })
  }
  heights.sort((a, b) => a - b)
  edges.sort((a, b) => a.low - b.low)

  const corner = (u: number, v: number): void => {
    const p = [0, 0, 0]
    p[i] = u
    p[j] = v
    p[k] = -(plane.constant + n[i] * u + n[j] * v) / n[k]
    out.push(p[0], p[1], p[2])
  }
  let next = 0
  let open: Edge[] = []
  let bottom = heights[0]
  for (const top of heights) {
    if (top - bottom <= SAME) continue
    const mid = (bottom + top) / 2
    while (next < edges.length && edges[next].low < mid) open.push(edges[next++])
    open = open.filter((e) => e.high > mid)
    const across = (e: Edge, v: number): number => e.at + (v - e.low) * e.slope
    open.sort((a, b) => across(a, mid) - across(b, mid))
    for (let e = 0; e + 1 < open.length; e += 2) {
      const [l, r] = [open[e], open[e + 1]]
      const [l0, l1, r0, r1] = [across(l, bottom), across(l, top), across(r, bottom), across(r, top)]
      corner(l0, bottom); corner(r0, bottom); corner(r1, top)
      corner(l0, bottom); corner(r1, top); corner(l1, top)
    }
    bottom = top
  }
}

/**
 * What `planes` keep of `triangles` (nine numbers each). The filling is cut
 * here and not by its material: a pass that draws the model with a material
 * of its own cuts it by every plane, and the filling lies on one of them.
 */
export function keepInside(triangles: readonly number[], planes: readonly THREE.Plane[]): number[] {
  let kept = [...triangles]
  for (const plane of planes) {
    const next: number[] = []
    for (let i = 0; i + 8 < kept.length; i += 9) {
      const ring: THREE.Vector3[] = []
      for (let c = 0; c < 3; c++) {
        const p = new THREE.Vector3().fromArray(kept, i + c * 3)
        const q = new THREE.Vector3().fromArray(kept, i + ((c + 1) % 3) * 3)
        const [dp, dq] = [plane.distanceToPoint(p), plane.distanceToPoint(q)]
        if (dp >= 0) ring.push(p)
        if (dp >= 0 !== dq >= 0) ring.push(p.clone().lerp(q, dp / (dp - dq)))
      }
      for (let c = 1; c + 1 < ring.length; c++) next.push(...ring[0].toArray(), ...ring[c].toArray(), ...ring[c + 1].toArray())
    }
    kept = next
  }
  return kept
}

/** The material of the filled faces: one flat color, which erases like any
 *  other face while the line pass draws (`mask` is `FaceLook.hewMask`). */
export function sectionFillMaterial(color: THREE.ColorRepresentation, mask: { value: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    // A face of the solid may lie in the plane; the filling wins the tie.
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.hewMask = mask
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float hewMask;\nvoid main() {')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif ( hewMask > 0.5 ) gl_FragColor = vec4( 0.0 );')
  }
  m.customProgramCacheKey = () => 'hew_section_fill'
  return m
}
