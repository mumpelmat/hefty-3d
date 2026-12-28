import { describe, expect, it } from 'vitest'
import { matchPicture, onRedAxis, rollZoom, startLines, type Point, type PictureLines } from './matchPicture'

type V3 = [number, number, number]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n] }

/** A picture's projection: a camera at `eye` looking at `target`, turned by
 *  `roll` degrees about the way it looks. */
function picture(eye: V3, target: V3, fov: number, aspect: number, roll = 0) {
  const fw = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]])
  const r0 = unit(cross(fw, [0, 0, 1]))
  const u0 = cross(r0, fw)
  const [c, s] = [Math.cos((roll * Math.PI) / 180), Math.sin((roll * Math.PI) / 180)]
  const mix = (a: V3, b: V3, x: number, y: number): V3 => [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y]
  const right = mix(r0, u0, c, -s)
  const up = mix(r0, u0, s, c)
  const f = 0.5 / Math.tan((fov * Math.PI) / 360)
  return (p: V3): Point => {
    const d: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
    const z = dot(d, fw)
    return [(f * dot(d, right)) / z / aspect + 0.5, 0.5 - (f * dot(d, up)) / z]
  }
}
/** What a person would draw in it: two edges each way, on the ground and on
 *  a table, the origin and 1.5 m along red. */
const drawn = (at: (p: V3) => Point): PictureLines => ({
  red: [[at([0, 0, 0]), at([2, 0, 0])], [at([0.2, 1, 0.7]), at([1.8, 1, 0.7])]],
  green: [[at([0, 0, 0]), at([0, 1.5, 0])], [at([2, 0.1, 0.7]), at([2, 1.4, 0.7])]],
  origin: at([0, 0, 0]),
  end: at([1.5, 0, 0]),
  meters: 1.5,
  fovDeg: 45,
})

describe('matchPicture', () => {
  it('finds the camera a picture was taken with', () => {
    for (const [eye, target, fov, aspect] of [
      [[-3, -4, 1.6], [0.5, 0.5, 0.3], 50, 1.5],
      [[5, -3, 2.4], [0.8, 0.6, 0], 38, 1.33],
      [[-2, -6, 4], [1, 0.5, 0], 62, 0.75],
      [[3.5, 4.5, 1.2], [0.5, 0.5, 0.5], 45, 1.78],
    ] as [V3, V3, number, number][]) {
      const m = matchPicture(drawn(picture(eye, target, fov, aspect)), aspect)
      if (!m.ok) throw new Error(m.fault)
      expect(m.lens).toBe(true)
      expect(m.camera.fovDeg).toBeCloseTo(fov, 4)
      expect(m.camera.roll).toBeCloseTo(0, 4)
      m.camera.eye.forEach((v, i) => expect(v).toBeCloseTo(eye[i], 4))
      const way = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]])
      const found = unit([m.camera.target[0] - eye[0], m.camera.target[1] - eye[1], m.camera.target[2] - eye[2]])
      found.forEach((v, i) => expect(v).toBeCloseTo(way[i], 4))
    }
  })

  it('draws the model where the picture shows it, in a picture held askew too', () => {
    const [eye, target]: [V3, V3] = [[-3, -4, 1.6], [0.5, 0.5, 0.3]]
    const at = picture(eye, target, 50, 1.5, 4)
    const m = matchPicture(drawn(at), 1.5)
    if (!m.ok) throw new Error(m.fault)
    for (const p of [[1, 1, 1], [2, 0, 0], [0, 2, 0.5]] as V3[]) {
      const [a, b] = [m.project(p)!, at(p)]
      expect(a[0]).toBeCloseTo(b[0], 6)
      expect(a[1]).toBeCloseTo(b[1], 6)
    }
    expect(Math.abs(m.camera.roll)).toBeCloseTo(4, 4)
    m.camera.eye.forEach((v, i) => expect(v).toBeCloseTo(eye[i], 4))
    // What is left of the picture once it is level.
    expect(Math.tan((m.camera.fovDeg * Math.PI) / 360)).toBeCloseTo(Math.tan((25 * Math.PI) / 180) * rollZoom(1.5, 4), 6)
  })

  it('takes the assumed lens when one direction does not converge', () => {
    // Straight at a wall: red stays level in the picture.
    const at = picture([1, -5, 1.5], [1, 0, 0.5], 40, 1.5)
    const m = matchPicture({ ...drawn(at), fovDeg: 40 }, 1.5)
    if (!m.ok) throw new Error(m.fault)
    expect(m.lens).toBe(false)
    m.camera.eye.forEach((v, i) => expect(v).toBeCloseTo([1, -5, 1.5][i], 1))
  })

  it('red goes the way the length was drawn, and the ground lies below', () => {
    const at = picture([-3, -4, 1.6], [0.5, 0.5, 0.3], 50, 1.5)
    const back = matchPicture({ ...drawn(at), end: at([-0.8, 0, 0]), meters: 0.8 }, 1.5)
    if (!back.ok) throw new Error(back.fault)
    expect(back.camera.eye[0]).toBeCloseTo(3, 4)
    expect(back.camera.eye[1]).toBeCloseTo(4, 4)
    expect(back.camera.eye[2]).toBeCloseTo(1.6, 4)
  })

  // `pictures/room.webp` was cut with a vertical angle of 58 degrees, 16
  // degrees down and level. The lines are read off the photo by eye: the wall
  // on the floor, and the edges of the carpet.
  it('finds the camera of a real photo from lines laid by eye', () => {
    const line = (...n: [number, number, number, number]): [Point, Point] => [[n[0] / 1500, n[1] / 1000], [n[2] / 1500, n[3] / 1000]]
    const m = matchPicture({
      red: [line(935, 632, 1390, 795), line(380, 880, 465, 1000)],
      green: [line(90, 850, 930, 540), line(1265, 1000, 1390, 795)],
      origin: [380 / 1500, 0.88], end: [465 / 1500, 1], meters: 1, fovDeg: 45,
    }, 1.5)
    if (!m.ok) throw new Error(m.fault)
    const { eye, target, fovDeg, roll } = m.camera
    const down = Math.atan2(eye[2] - target[2], Math.hypot(target[0] - eye[0], target[1] - eye[1])) * 180 / Math.PI
    expect({ fov: Math.abs(fovDeg - 58) < 4, down: Math.abs(down - 16) < 3, level: Math.abs(roll) < 2 }, `${fovDeg} ${down} ${roll}`).toEqual({ fov: true, down: true, level: true })
  })

  it('says what is wrong with lines that fit no camera', () => {
    const good = drawn(picture([-3, -4, 1.6], [0.5, 0.5, 0.3], 50, 1.5))
    const fault = (l: PictureLines) => { const m = matchPicture(l, 1.5); return m.ok ? null : m.fault }
    expect(fault({ ...good, red: [good.red[0], good.red[0]] })).toBe('line')
    // Laid on one another by hand: off by a pixel, one line all the same.
    const [[x, y], [u, v]] = good.red[0]
    for (const [a, b] of [[0.001, 0], [0, 0.001], [0.001, 0.002], [-0.001, 0.001]]) {
      expect(fault({ ...good, red: [good.red[0], [[x, y + a], [u, v + b]]] }), `${a} ${b}`).toBe('line')
    }
    expect(fault({ ...good, green: good.red })).toBe('angle')
    expect(fault({ ...good, origin: [0.5, 0.01], end: [0.6, 0.01] })).toBe('ground')
  })

  it('starts from lines that fit a camera, and the end of the length slides on red', () => {
    for (const aspect of [0.6, 1, 1.5, 2.2]) {
      const lines = startLines(aspect)
      expect(matchPicture(lines, aspect).ok, String(aspect)).toBe(true)
      for (const p of [...lines.red.flat(), ...lines.green.flat(), lines.origin, lines.end]) for (const n of p) expect(n > 0.02 && n < 0.98, `${aspect}: ${p.join()}`).toBe(true)
    }
    const start = startLines(1.5)
    const p = onRedAxis(start, [0.7, 0.2], 1.5)
    expect(matchPicture({ ...start, end: p }, 1.5).ok).toBe(true)
    const again = onRedAxis(start, p, 1.5)
    expect(again[0]).toBeCloseTo(p[0], 9)
    expect(again[1]).toBeCloseTo(p[1], 9)
  })
})
