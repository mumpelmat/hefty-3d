/**
 * pictureCamera — the view a style's background picture was taken from, put
 * where the model is. In that view the model stands in the picture in the
 * right perspective.
 */
import type { PictureCamera } from './styleSettings'

type V3 = [number, number, number]
export interface Box { min: ArrayLike<number>; max: ArrayLike<number> }
export interface PictureView { eye: V3; target: V3; up: V3; fovDeg: number }

/** A model far smaller than the free space fills this much of it, so that it
 *  is not a speck on the bench. */
const SMALL = 0.25

/**
 * The picture's view for a model that takes up `box` (null: an empty one).
 *
 * A camera that comes with `room` stands around the picture's own origin: a
 * free place in the picture, `room` meters wide, deep and high. The model is
 * put there at its true size when it fits; a house on a workbench becomes a
 * scale model by moving the camera away in proportion, which leaves the
 * picture as it is. Without `room` the camera is where the person lined it
 * up, in the model's own coordinates. A window narrower than the picture
 * (`aspect`) cuts its sides, and the free space with them.
 */
export function pictureView(cam: PictureCamera, box: Box | null, aspect = cam.aspect): PictureView {
  const { eye, target, up, fovDeg, room } = cam
  if (room === null) return { eye, target, up, fovDeg }
  const size = box === null ? [0, 0, 0] : [0, 1, 2].map((i) => box.max[i] - box.min[i])
  const share = Math.max(size[0] / (room[0] * Math.min(1, aspect / cam.aspect)), size[1] / room[1], size[2] / room[2])
  const scale = share > 1 ? share : share > 0 && share < SMALL ? share / SMALL : 1
  const at = box === null ? [0, 0, 0] : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.min[2]]
  const place = (p: V3): V3 => [at[0] + p[0] * scale, at[1] + p[1] * scale, at[2] + p[2] * scale]
  return { eye: place(eye), target: place(target), up, fovDeg }
}

/** Whether a view looks as the picture's does: the same way through the same
 *  lens, wherever it stands. */
export function looksAsPicture(cam: PictureCamera, view: { eye: V3; target: V3; fovDeg: number }): boolean {
  if (Math.abs(cam.fovDeg - view.fovDeg) > 0.01) return false
  const way = (a: V3, b: V3): V3 => {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const n = Math.hypot(...d) || 1
    return [d[0] / n, d[1] / n, d[2] / n]
  }
  const p = way(cam.eye, cam.target)
  const q = way(view.eye, view.target)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-4
}

/** The vertical angle a window `aspect` wide sees of a picture that covers
 *  it (degrees). */
export function coveredFov(cam: PictureCamera, aspect: number): number {
  const half = Math.tan((cam.fovDeg * Math.PI) / 360) * Math.min(1, cam.aspect / aspect)
  return (Math.atan(half) * 360) / Math.PI
}
