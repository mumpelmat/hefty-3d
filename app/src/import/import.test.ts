import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { colladaUnit, comparedUnit, sizeText, stlExtent } from './fileSize'
import { importAnchor, importPlacement } from './placement'
import { setLengthUnit } from '../settings/units'

const bytes = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)))

afterEach(() => setLengthUnit('m'))

describe('the size of a file', () => {
  it('reads an STL’s extent from either form, and none from garbage', () => {
    for (const name of ['cube_binary.stl', 'cube_ascii.stl']) {
      const e = stlExtent(bytes(`../../e2e/fixtures/stl/${name}`))!
      for (const v of e) expect(v).toBeCloseTo(10, 5)
    }
    expect(stlExtent(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(stlExtent(new Uint8Array(200).fill(255))).toBeNull()
  })

  it('reads the unit a COLLADA file names, and meters when it names none', () => {
    const text = (s: string) => new TextEncoder().encode(s)
    expect(colladaUnit(text('<asset><unit meter="0.0254000" name="inch" /></asset>'))).toBeCloseTo(0.0254)
    expect(colladaUnit(text("<unit name='mm' meter='0.001'/>"))).toBeCloseTo(0.001)
    expect(colladaUnit(text('<asset/>'))).toBe(1)
    expect(colladaUnit(text('<unit meter="0"/>'))).toBe(1)
  })

  it('compares a tiny model as millimeters meant larger, any other as meters', () => {
    expect(comparedUnit([0.0124, 0.008, 0.003])).toBe(0.001)
    expect(comparedUnit([12.4, 8, 3])).toBe(1)
  })

  it('never shows a small part as zero meters', () => {
    setLengthUnit('m')
    expect(sizeText([12.4, 8.1, 3])).toMatch(/12\.4.* m × 8\.1.* m × 3.* m/)
    expect(sizeText([0.0124, 0.0081, 0.003])).toMatch(/12\.4.* mm × 8\.1.* mm × 3.* mm/)
  })
})

describe('where a file hangs on the pointer', () => {
  it('by its origin when that is in or beside it, else by the middle of its underside', () => {
    expect(importAnchor([0, 0, 0], [2, 1, 1])).toEqual([0, 0, 0])
    expect(importAnchor([0.5, 0.5, 0], [2, 2, 1])).toEqual([0, 0, 0])
    expect(importAnchor([5000, 200, 3], [5010, 206, 6])).toEqual([5005, 203, 3])
  })

  it('at the chosen scale', () => {
    const p = importPlacement({ bboxMin: [0, 0, 0], bboxMax: [2, 1, 1] }, 0.5)
    expect(p.bboxMax).toEqual([1, 0.5, 0.5])
    expect(p.orientation).toEqual([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0])
  })
})
