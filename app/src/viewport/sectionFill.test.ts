import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { fillProfileInto, keepInside } from './sectionFill'

/** The segments of a closed loop, each given in the direction `flip` picks. */
function loop(points: [number, number, number][], flip = (_: number) => false): number[] {
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]
    return flip(i) ? [...q, ...p] : [...p, ...q]
  })
}
function area(triangles: number[]): number {
  const t = new THREE.Triangle()
  let sum = 0
  for (let i = 0; i < triangles.length; i += 9) {
    t.a.fromArray(triangles, i)
    t.b.fromArray(triangles, i + 3)
    t.c.fromArray(triangles, i + 6)
    sum += t.getArea()
  }
  return sum
}
const square = (r: number, z = 0): [number, number, number][] => [[-r, -r, z], [r, -r, z], [r, r, z], [-r, r, z]]
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)

describe('fillProfileInto', () => {
  it('fills a square, whichever way its segments run', () => {
    for (const flip of [() => false, () => true, (i: number) => i % 2 === 0]) {
      const out: number[] = []
      fillProfileInto(out, loop(square(1), flip), FLOOR)
      expect(area(out)).toBeCloseTo(4, 9)
    }
  })

  it('leaves a hole open, and fills what stands inside it', () => {
    const out: number[] = []
    fillProfileInto(out, [...loop(square(3)), ...loop(square(2)), ...loop(square(1))], FLOOR)
    expect(area(out)).toBeCloseTo(36 - 16 + 4, 9)
  })

  it('fills a concave outline and a circle', () => {
    const l: [number, number, number][] = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]]
    const a: number[] = []
    fillProfileInto(a, loop(l), FLOOR)
    expect(area(a)).toBeCloseTo(3, 9)
    const c: number[] = []
    const n = 96
    fillProfileInto(c, loop(Array.from({ length: n }, (_, i) => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n), 0])), FLOOR)
    expect(area(c)).toBeCloseTo((n / 2) * Math.sin((2 * Math.PI) / n), 6)
  })

  it('lies on a plane that leans any way', () => {
    for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [1, 2, 3], [-3, 1, 0.5]]) {
      const normal = new THREE.Vector3(x, y, z).normalize()
      const plane = new THREE.Plane(normal, -0.7)
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal)
      const on = square(1).map((p) => new THREE.Vector3(...p).applyQuaternion(turn).addScaledVector(normal, 0.7).toArray())
      const out: number[] = []
      fillProfileInto(out, loop(on), plane)
      expect(area(out)).toBeCloseTo(4, 9)
      for (let i = 0; i < out.length; i += 3) expect(plane.distanceToPoint(new THREE.Vector3().fromArray(out, i))).toBeCloseTo(0, 9)
    }
  })
})

describe('keepInside', () => {
  it('cuts the filling where another plane does', () => {
    const out: number[] = []
    fillProfileInto(out, loop(square(1)), FLOOR)
    const right = new THREE.Plane(new THREE.Vector3(1, 0, 0), -0.25)
    expect(area(keepInside(out, [right]))).toBeCloseTo(1.5, 9)
    expect(area(keepInside(out, [right, new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)]))).toBeCloseTo(0.75, 9)
    expect(keepInside(out, [new THREE.Plane(new THREE.Vector3(1, 0, 0), -2)])).toEqual([])
    expect(keepInside(out, [])).toEqual(out)
  })
})
