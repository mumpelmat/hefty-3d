/** What the selection tint covers of a drawn shape, against the REAL kernel. */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import { ctxOfPlane, draftRef, invalidatePlaneUnits, readPlaneUnits, type PlaneUnitsScene } from '../tools/planeUnits'
import { draftFillTriangles } from './draftFill'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  await init({ module_or_path: await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm')) })
})

type P = [number, number, number]
const GROUND = ctxOfPlane([0, 0, 0], [0, 0, 1])!

function square(scene: Scene, x: number, y: number, size: number): void {
  const p: P[] = [[x, y, 0], [x + size, y, 0], [x + size, y + size, 0], [x, y + size, 0], [x, y, 0]]
  const d = scene.draft_begin_ctx(GROUND, 'Line')
  for (let i = 0; i + 1 < p.length; i++) scene.draft_add_segment(d, ...p[i], ...p[i + 1]).free()
  scene.draft_end(d)
  invalidatePlaneUnits()
}

const area = (fills: Float32Array[]): number => {
  let sum = 0
  for (const t of fills) {
    for (let i = 0; i + 8 < t.length; i += 9) {
      sum += Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2
    }
  }
  return sum
}

describe('draftFillTriangles', () => {
  it('covers the shape that is selected, not the one beside it', () => {
    const scene = new Scene()
    square(scene, 0, 0, 2)
    square(scene, 5, 0, 3)
    const s = scene as unknown as PlaneUnitsScene
    const areas = [...readPlaneUnits(s, GROUND)!.unitByKey.values()].map((u) => area(draftFillTriangles(s, draftRef('draft-island', GROUND, u.key))))
    expect(areas.map((a) => Math.round(a * 1e3) / 1e3).sort()).toEqual([4, 9])
  })

  it('leaves out what lies in a hole, and fills nothing for a line', () => {
    const scene = new Scene()
    square(scene, 0, 0, 4)
    square(scene, 1, 1, 2)
    const s = scene as unknown as PlaneUnitsScene
    const pu = readPlaneUnits(s, GROUND)!
    const areas = [...pu.regionByKey.keys()].map((k) => area(draftFillTriangles(s, draftRef('draft-region', GROUND, k))))
    expect(areas.map((a) => Math.round(a * 1e3) / 1e3).sort((a, b) => a - b)).toEqual([4, 12])
    const edge = [...pu.edgeByKey.keys()][0]
    expect(draftFillTriangles(s, draftRef('draft-edge', GROUND, edge))).toEqual([])
  })
})
