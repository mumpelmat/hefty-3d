/**
 * matchPicture — the camera a picture was taken with, from lines a person
 * lays along edges in it.
 *
 * Lines that are parallel in the world meet in one point of a picture. Two
 * such points, of two directions at right angles, give the lens and the way
 * the camera looks; the origin and one known length give where it stands.
 * Pure: no three.js, no DOM.
 *
 * Points are shares of the picture, (0, 0) its top left and (1, 1) its
 * bottom right. Inside, the picture is one unit high and centered.
 */
import type { PictureCamera } from './styleSettings'

export type Point = [number, number]
export type Line = [Point, Point]
type V3 = [number, number, number]

export interface PictureLines {
  /** Two lines along the red axis, and two along the green. */
  red: [Line, Line]
  green: [Line, Line]
  /** Where the model's origin is, on the ground. */
  origin: Point
  /** A point along the red axis from there, and how far it is in meters. */
  end: Point
  meters: number
  /** The vertical angle to take when the lines do not tell it (degrees). */
  fovDeg: number
}

export type MatchFault =
  /** Two lines of one color are the same line, or have no length. */
  | 'line'
  /** No lens sees the two directions at right angles like this. */
  | 'angle'
  /** The origin or the length lies beyond the horizon. */
  | 'ground'

export type Match =
  | {
      ok: true
      camera: PictureCamera
      /** Whether the lines told the lens; else it is the assumed one. */
      lens: boolean
      /** Where a point of the model is in the picture, or null behind the
       *  camera: to draw the ground over it. */
      project(p: V3): Point | null
    }
  | { ok: false; fault: MatchFault }

/** A vanishing point this many pictures away is none: the lines are
 *  parallel in the picture. */
const FAR = 25
const MIN_FOV = 8
const MAX_FOV = 125

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const scaled = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const unit = (a: V3): V3 => scaled(a, 1 / (Math.hypot(...a) || 1))
const DEG = Math.PI / 180

const inside = (p: Point, aspect: number): V3 => [(p[0] - 0.5) * aspect, 0.5 - p[1], 1]
const focalOf = (fovDeg: number): number => 0.5 / Math.tan((fovDeg * DEG) / 2)

/** Two lines are one when both ends of the second lie this near the first (a
 *  share of the picture's height, about two pixels in the dialog): a hand
 *  that lays one on the other is off by that much, and where such lines meet
 *  is chance. */
const ONE_LINE = 0.004

/** Where the two lines meet: (x, y, w), w 0 when they are parallel. Null
 *  when they are one line or have no length. */
function meet([a, b]: [Line, Line], aspect: number): V3 | null {
  const lines = [a, b].map(([p, q]) => {
    const [u, v] = [inside(p, aspect), inside(q, aspect)]
    return Math.hypot(u[0] - v[0], u[1] - v[1]) < 0.01 ? null : unit(cross(u, v))
  })
  if (lines[0] === null || lines[1] === null) return null
  const [l] = lines
  const off = b.map((p) => Math.abs(dot(l, inside(p, aspect))) / Math.hypot(l[0], l[1]))
  if (Math.max(...off) < ONE_LINE) return null
  const at = cross(lines[0], lines[1])
  if (Math.hypot(...at) < 1e-4) return null
  if (Math.hypot(at[0], at[1]) > FAR * Math.abs(at[2])) return unit([at[0], at[1], 0])
  return [at[0] / at[2], at[1] / at[2], 1]
}

/** How much smaller a view turned by `rollDeg` is, to stay in a picture. */
export function rollZoom(aspect: number, rollDeg: number): number {
  const c = Math.abs(Math.cos(rollDeg * DEG))
  const s = Math.abs(Math.sin(rollDeg * DEG))
  return Math.min(aspect / (aspect * c + s), 1 / (aspect * s + c))
}

export function matchPicture(lines: PictureLines, aspect: number): Match {
  const v1 = meet(lines.red, aspect)
  const v2 = meet(lines.green, aspect)
  if (v1 === null || v2 === null) return { ok: false, fault: 'line' }

  // The lens under which the two directions stand at right angles.
  const lens = v1[2] !== 0 && v2[2] !== 0
  let f = focalOf(lines.fovDeg)
  if (lens) {
    const square = -(v1[0] * v2[0] + v1[1] * v2[1])
    if (square < focalOf(MAX_FOV) ** 2 || square > focalOf(MIN_FOV) ** 2) return { ok: false, fault: 'angle' }
    f = Math.sqrt(square)
  }
  // The camera looks along -z; x is right, y up.
  let red = unit([v1[0], v1[1], -f * v1[2]])
  let green = unit([v2[0], v2[1], -f * v2[2]])
  if (!lens) {
    // The one that does not converge gives way to a right angle.
    const off = dot(red, green)
    if (Math.abs(off) > 0.5) return { ok: false, fault: 'angle' }
    if (v1[2] === 0) red = unit([red[0] - green[0] * off, red[1] - green[1] * off, red[2] - green[2] * off])
    else green = unit([green[0] - red[0] * off, green[1] - red[1] * off, green[2] - red[2] * off])
  }

  const o = inside(lines.origin, aspect)
  const e = inside(lines.end, aspect)
  const ray: V3 = [o[0], o[1], -f]
  // Red runs from the origin to the end of the length.
  const [dx, dy] = [red[0] + (o[0] * red[2]) / f, red[1] + (o[1] * red[2]) / f]
  if (dx * (e[0] - o[0]) + dy * (e[1] - o[1]) < 0) red = scaled(red, -1)
  // Blue points up: the origin lies below the camera.
  let blue = cross(red, green)
  if (dot(blue, ray) > 0) {
    green = scaled(green, -1)
    blue = scaled(blue, -1)
  }
  if (-dot(blue, unit(ray)) < 0.01 || (blue[1] < 0 && Math.abs(blue[2]) < 0.95)) return { ok: false, fault: 'ground' }

  // How far away the origin is, for the length to look as long as it does.
  const k = Math.abs(e[0] - o[0]) > Math.abs(e[1] - o[1]) ? 0 : 1
  const span = f * (e[k] - o[k])
  if (Math.abs(span) < 1e-6) return { ok: false, fault: 'line' }
  const t = (lines.meters * (f * red[k] + e[k] * red[2])) / span
  if (!(t > 0) || !Number.isFinite(t)) return { ok: false, fault: 'ground' }
  const at = scaled(ray, t)

  const world = (p: V3): V3 => [dot(p, red), dot(p, green), dot(p, blue)]
  const eye = scaled(world(at), -1)
  const forward = world([0, 0, -1])
  const right = world([1, 0, 0])
  const up = world([0, 1, 0])

  // Hefty's camera stands level, so a picture that does not is turned.
  let rollDeg = 0
  let level: V3 = up
  if (Math.abs(forward[2]) < 0.9995) {
    const across = unit(cross(forward, [0, 0, 1]))
    rollDeg = Math.atan2(dot(across, up), dot(across, right)) / DEG
    level = [0, 0, 1]
    if (Math.abs(rollDeg) > 45) return { ok: false, fault: 'ground' }
  }
  const far = Math.hypot(...at)
  const camera: PictureCamera = {
    eye,
    target: [eye[0] + forward[0] * far, eye[1] + forward[1] * far, eye[2] + forward[2] * far],
    up: level,
    fovDeg: (2 * Math.atan((0.5 * rollZoom(aspect, rollDeg)) / f)) / DEG,
    aspect,
    roll: rollDeg,
    room: null,
  }
  return {
    ok: true,
    camera,
    lens,
    project: (p) => {
      const d: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
      const z = dot(d, forward)
      if (z < 1e-3 * far) return null
      return [((f * dot(d, right)) / z) / aspect + 0.5, 0.5 - (f * dot(d, up)) / z]
    },
  }
}

/** Where on the red axis through the origin a point nearest to `p` lies: the
 *  end of the known length slides along it. */
export function onRedAxis(lines: PictureLines, p: Point, aspect: number): Point {
  const v = meet(lines.red, aspect)
  const o = inside(lines.origin, aspect)
  if (v === null) return p
  const way = v[2] === 0 ? [v[0], v[1]] : [v[0] - o[0], v[1] - o[1]]
  const n = Math.hypot(way[0], way[1]) || 1
  const q = inside(p, aspect)
  let s = ((q[0] - o[0]) * way[0] + (q[1] - o[1]) * way[1]) / (n * n)
  // Short of the point where the axis ends in the distance.
  if (v[2] !== 0) s = Math.min(s, 0.95)
  if (Math.abs(s) * n < 0.02) s = (s < 0 ? -0.02 : 0.02) / n
  return [(o[0] + way[0] * s) / aspect + 0.5, 0.5 - (o[1] + way[1] * s)]
}

/** Lines to start from: a rectangle on the ground, seen from a little to
 *  the left, as wide as the picture allows. */
export function startLines(aspect: number): PictureLines {
  const eye: V3 = [-1.7, -2.9, 1.9]
  const forward = unit([0.8 - eye[0], 0.6 - eye[1], -eye[2]])
  const right = unit(cross(forward, [0, 0, 1]))
  const up = cross(right, forward)
  const f = Math.min(1.25, 1.05 * aspect)
  const at = (x: number, y: number): Point => {
    const d: V3 = [x - eye[0], y - eye[1], -eye[2]]
    const z = dot(d, forward)
    return [(f * dot(d, right)) / z / aspect + 0.5, 0.5 - (f * dot(d, up)) / z]
  }
  return {
    red: [[at(0.2, 0), at(1.4, 0)], [at(0.2, 1.2), at(1.4, 1.2)]],
    green: [[at(0, 0.15), at(0, 1.05)], [at(1.6, 0.15), at(1.6, 1.05)]],
    origin: at(0.35, 0.4),
    end: at(1.1, 0.4),
    meters: 1,
    fovDeg: 45,
  }
}
