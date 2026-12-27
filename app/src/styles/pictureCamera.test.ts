import { describe, expect, it } from 'vitest'
import { builtinSettings, builtinStyle } from './builtinStyles'
import { coveredFov, looksAsPicture, pictureView } from './pictureCamera'
import type { PictureCamera } from './styleSettings'

const CAM: PictureCamera = { eye: [0, -2, 1], target: [0, 0, 0], up: [0, 0, 1], fovDeg: 40, aspect: 1.5, roll: 0, room: [1, 1, 0.5] }
const box = (w: number, d: number, h: number, x = 0, y = 0, z = 0) => ({ min: [x, y, z], max: [x + w, y + d, z + h] })
const dist = (v: { eye: number[]; target: number[] }) => Math.hypot(...v.eye.map((n, i) => n - v.target[i]))

describe('pictureView', () => {
  it('stands around the middle of the model\'s foot, at true size when it fits', () => {
    const v = pictureView(CAM, box(0.4, 0.6, 0.3, 10, 20, 3))
    expect(v.target).toEqual([10.2, 20.3, 3])
    expect(dist(v)).toBeCloseTo(Math.sqrt(5), 9)
    expect(pictureView(CAM, null)).toEqual({ eye: CAM.eye, target: CAM.target, up: CAM.up, fovDeg: 40 })
  })

  it('moves away in proportion for a house, and near for something tiny', () => {
    expect(dist(pictureView(CAM, box(8, 6, 6)))).toBeCloseTo(12 * Math.sqrt(5), 9)
    expect(dist(pictureView(CAM, box(0.05, 0.01, 0.01)))).toBeCloseTo(0.2 * Math.sqrt(5), 9)
    // The picture is the same picture from there.
    expect(looksAsPicture(CAM, pictureView(CAM, box(8, 6, 6, 5, 5, 5)))).toBe(true)
  })

  it('has less room in a narrow window', () => {
    expect(dist(pictureView(CAM, box(1, 0.1, 0.1), 0.75))).toBeCloseTo(2 * Math.sqrt(5), 9)
  })

  it('leaves a camera the person lined up where it is', () => {
    const own = { ...CAM, room: null }
    expect(pictureView(own, box(8, 6, 6, 5, 5, 5)).eye).toEqual(CAM.eye)
  })
})

describe('looksAsPicture', () => {
  it('goes by the way it looks and the lens', () => {
    expect(looksAsPicture(CAM, { eye: [5, 3, 1], target: [5, 5, 0], fovDeg: 40 })).toBe(true)
    expect(looksAsPicture(CAM, { eye: [5, 3, 1], target: [5, 5, 0], fovDeg: 45 })).toBe(false)
    expect(looksAsPicture(CAM, { eye: [5, 3, 1.1], target: [5, 5, 0], fovDeg: 40 })).toBe(false)
  })
})

it('coveredFov sees all of the height, or what a wide window leaves of it', () => {
  expect(coveredFov(CAM, 1)).toBeCloseTo(40, 9)
  expect(coveredFov(CAM, 3)).toBeCloseTo((Math.atan(Math.tan((20 * Math.PI) / 180) / 2) * 360) / Math.PI, 9)
})

it('the bench of the built-in style lies where the picture shows it', () => {
  const cam = builtinSettings(builtinStyle('timber-bench')!).background.picture!.camera!
  // The corners of the bench top, in meters from the free place, and in the
  // picture (1492 by 964 pixels).
  const f = cam.target.map((t, i) => t - cam.eye[i])
  const n = Math.hypot(...f)
  const fw = f.map((v) => v / n)
  const flat = Math.hypot(fw[0], fw[1])
  const right = [fw[1] / flat, -fw[0] / flat, 0]
  const up = [-fw[2] * (fw[0] / flat), -fw[2] * (fw[1] / flat), flat]
  const focal = 964 / 2 / Math.tan((cam.fovDeg * Math.PI) / 360)
  const at = (x: number, y: number): [number, number] => {
    const d = [x - cam.eye[0], y - cam.eye[1], -cam.eye[2]]
    const dot = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]
    return [1492 / 2 + (focal * dot(right)) / dot(fw), 964 / 2 - (focal * dot(up)) / dot(fw)]
  }
  for (const [x, y, px, py] of [[-1.32, 0.659, 264, 370], [1.08, 0.659, 1434, 506]]) {
    const [u, v] = at(x, y)
    expect(Math.hypot(u - px, v - py)).toBeLessThan(15)
  }
  // Along its right edge, which runs from (1436, 540) to (1477, 920), and its
  // front edge, from (0, 660) to (1250, 937).
  const beside = ([u, v]: [number, number], [x0, y0, x1, y1]: number[]) =>
    Math.abs((u - x0) * (y1 - y0) - (v - y0) * (x1 - x0)) / Math.hypot(x1 - x0, y1 - y0)
  for (const y of [0.4, 0, -0.4]) expect(beside(at(1.08, y), [1436, 540, 1477, 920])).toBeLessThan(8)
  for (const x of [-0.6, 0, 0.6]) expect(beside(at(x, -0.659), [0, 660, 1250, 937])).toBeLessThan(12)
})
