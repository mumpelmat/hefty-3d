/**
 * styleSettings — what a style says about how the model is drawn
 * (HEW_FILE_FORMAT.md §4.17). The kernel stores the object and never reads
 * it; this module is the one place that knows its shape.
 *
 * `readStyle` takes whatever a file holds and answers with every setting
 * filled in and inside its range, so nothing after it has to check. It never
 * fails: a setting it cannot read falls back to the default. `writeStyle`
 * puts the settings back over the object they were read from, so a member a
 * later release added survives an edit here.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- tokens of the file format, never shown */

export type Hex = `#${string}`

/** How faces are colored. `hidden` paints them in the background, so only
 *  the lines remain. */
export type FaceMode = 'material' | 'single' | 'axis' | 'tag' | 'hidden'
export const FACE_MODES: readonly FaceMode[] = ['material', 'single', 'axis', 'tag', 'hidden']

/** The hand edges are drawn in. */
export type Stroke = 'clean' | 'pencil' | 'chalk' | 'crayon' | 'ink' | 'marker'
export const STROKES: readonly Stroke[] = ['clean', 'pencil', 'chalk', 'crayon', 'ink', 'marker']

/** What lies behind the model, fixed to the screen like a sheet. */
export type Paper = 'none' | 'paper' | 'kraft' | 'board' | 'grid' | 'graph' | 'dots' | 'canvas'
export const PAPERS: readonly Paper[] = ['none', 'paper', 'kraft', 'board', 'grid', 'graph', 'dots', 'canvas']

/** What the ground is made of, at real size. */
export type GroundPattern = 'none' | 'grass' | 'snow' | 'sand' | 'planks' | 'tiles' | 'asphalt' | 'water'
export const GROUND_PATTERNS: readonly GroundPattern[] = ['none', 'grass', 'snow', 'sand', 'planks', 'tiles', 'asphalt', 'water']

import type { PictureLines } from './matchPicture'

export type PictureFit = 'cover' | 'contain'

/** Where a watermark sits. */
export type MarkPlace =
  | 'fill' | 'tile'
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'center' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right'
export const MARK_PLACES: readonly MarkPlace[] = [
  'fill', 'tile', 'top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right',
]

/** The view a background picture was taken from: with it the model stands
 *  in the picture in the right perspective. */
export interface PictureCamera {
  eye: [number, number, number]
  target: [number, number, number]
  up: [number, number, number]
  /** Vertical angle over the whole height of the picture, in degrees. */
  fovDeg: number
  /** Width of the picture over its height. */
  aspect: number
  /** How far the picture was held askew, in degrees: it is drawn turned back,
   *  and `fovDeg` is what is left of its height then (`matchPicture.ts`). */
  roll: number
  /** The free space around the picture's origin the model is put into,
   *  meters wide, deep and high; null when the camera stands in the model's
   *  own coordinates (`pictureCamera.ts`). */
  room: [number, number, number] | null
}

export interface BackgroundPicture {
  /** The picture's name (`Scene.add_style_image`), or `builtin:` and the
   *  name of one that comes with the app. */
  image: string
  fit: PictureFit
  opacity: number
  camera: PictureCamera | null
  /** The lines the camera was found by, to go on from them. */
  match: PictureLines | null
}

export interface Watermark {
  image: string
  place: MarkPlace
  /** The picture's width as a share of the view's (its height for a tall
   *  one); for `tile`, the width of one tile. */
  size: number
  opacity: number
  /** In front of the model, or behind it. */
  front: boolean
}

export interface StyleSettings {
  faces: {
    mode: FaceMode
    front: Hex
    back: Hex
    /** How much light and shadow model the faces: 0 is flat color. */
    shade: number
    /** How much color a material keeps: 0 is gray. */
    saturation: number
    /** See-through materials stay see-through when faces are not colored
     *  by material. */
    glass: boolean
  }
  edges: {
    show: boolean
    color: Hex
    /** Edges along the red, green or blue axis take its color. */
    byAxis: boolean
    /** Width in pixels of a 96 dpi screen. */
    width: number
    /** Width of the line around what stands in front of something, 0 for
     *  none. */
    outline: number
    stroke: Stroke
  }
  axes: {
    /** On or off with the style; null leaves it to View ▸ Axes. */
    show: boolean | null
    /** Colors of their own, or null for the red, green and blue of the
     *  theme. */
    x: Hex | null
    y: Hex | null
    z: Hex | null
  }
  /** The grid on the ground; `show` as for the axes, null for View ▸ Grid. */
  grid: { show: boolean | null }
  background: {
    color: Hex
    /** The color at the bottom of the view, or null for one color. */
    bottom: Hex | null
    paper: Paper
    /** The lines, dots or fibers of the paper. */
    ink: Hex
    picture: BackgroundPicture | null
  }
  sky: { show: boolean; color: Hex; horizon: Hex }
  ground: { show: boolean; color: Hex; pattern: GroundPattern; opacity: number }
  /** At most `MAX_WATERMARKS`. */
  watermarks: Watermark[]
  section: { color: Hex; width: number; fill: Hex | null }
}

export const MAX_WATERMARKS = 2

/** The settings a style starts from, close to the app's own light look. */
export const DEFAULT_STYLE: StyleSettings = {
  faces: { mode: 'material', front: '#f4f4f2', back: '#9fb0c0', shade: 1, saturation: 1, glass: true },
  edges: { show: true, color: '#1a1a1a', byAxis: false, width: 1, outline: 0, stroke: 'clean' },
  axes: { show: null, x: null, y: null, z: null },
  grid: { show: null },
  background: { color: '#f2f5f9', bottom: null, paper: 'none', ink: '#c5ccd4', picture: null },
  sky: { show: false, color: '#9cc4e8', horizon: '#eaf3fa' },
  ground: { show: false, color: '#b9c3ce', pattern: 'none', opacity: 1 },
  watermarks: [],
  section: { color: '#000000', width: 3, fill: null },
}

/** Any subset of the settings, as a preset states them. */
export type StylePatch = { [K in keyof StyleSettings]?: StyleSettings[K] extends unknown[] ? StyleSettings[K] : Partial<StyleSettings[K]> }

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const objectAt = (v: Json, key: string): Json => (isObject(v[key]) ? v[key] : {})

function hex(v: unknown, fallback: Hex): Hex {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? (v.toLowerCase() as Hex) : fallback
}
const hexOrNull = (v: unknown, fallback: Hex | null): Hex | null =>
  v === null ? null : typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? (v.toLowerCase() as Hex) : fallback
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback
const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  typeof v === 'string' && (all as readonly string[]).includes(v) ? (v as T) : fallback
const imageName = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v.length <= 200 ? v : null)

function triple(v: unknown): [number, number, number] | null {
  return Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === 'number' && Number.isFinite(c))
    ? [v[0], v[1], v[2]]
    : null
}

function readCamera(v: unknown): PictureCamera | null {
  if (!isObject(v)) return null
  const eye = triple(v.eye)
  const target = triple(v.target)
  const up = triple(v.up)
  if (eye === null || target === null || up === null) return null
  if (Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]) < 1e-6 || Math.hypot(...up) < 1e-6) return null
  const room = triple(v.room)
  return { eye, target, up, fovDeg: num(v.fovDeg, 1, 150, 35), aspect: num(v.aspect, 0.1, 10, 1.5), roll: num(v.roll, -45, 45, 0), room: room !== null && room.every((n) => n > 0) ? room : null }
}

function readLines(v: unknown): PictureLines | null {
  if (!isObject(v)) return null
  const point = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n))
  const line = (l: unknown): boolean => Array.isArray(l) && l.length === 2 && l.every(point)
  const two = (l: unknown): boolean => Array.isArray(l) && l.length === 2 && l.every(line)
  if (!two(v.red) || !two(v.green) || !point(v.origin) || !point(v.end) || typeof v.meters !== 'number' || !(v.meters > 0)) return null
  return { red: v.red, green: v.green, origin: v.origin, end: v.end, meters: v.meters, fovDeg: num(v.fovDeg, 8, 125, 45) } as PictureLines
}

function readPicture(v: unknown): BackgroundPicture | null {
  if (!isObject(v)) return null
  const image = imageName(v.image)
  if (image === null) return null
  return {
    image,
    fit: oneOf(v.fit, ['cover', 'contain'] as const, 'cover'),
    opacity: num(v.opacity, 0, 1, 1),
    camera: readCamera(v.camera),
    match: readLines(v.match),
  }
}

function readWatermark(v: unknown): Watermark | null {
  if (!isObject(v)) return null
  const image = imageName(v.image)
  if (image === null) return null
  return {
    image,
    place: oneOf(v.place, MARK_PLACES, 'bottom-right'),
    size: num(v.size, 0.02, 1, 0.2),
    opacity: num(v.opacity, 0, 1, 1),
    front: bool(v.front, true),
  }
}

/** Every setting of `raw`, filled in from `base` and held to its range. */
export function readStyle(raw: unknown, base: StyleSettings = DEFAULT_STYLE): StyleSettings {
  const s = isObject(raw) ? raw : {}
  const faces = objectAt(s, 'faces')
  const edges = objectAt(s, 'edges')
  const axes = objectAt(s, 'axes')
  const grid = objectAt(s, 'grid')
  const background = objectAt(s, 'background')
  const sky = objectAt(s, 'sky')
  const ground = objectAt(s, 'ground')
  const section = objectAt(s, 'section')
  return {
    faces: {
      mode: oneOf(faces.mode, FACE_MODES, base.faces.mode),
      front: hex(faces.front, base.faces.front),
      back: hex(faces.back, base.faces.back),
      shade: num(faces.shade, 0, 1, base.faces.shade),
      saturation: num(faces.saturation, 0, 1, base.faces.saturation),
      glass: bool(faces.glass, base.faces.glass),
    },
    edges: {
      show: bool(edges.show, base.edges.show),
      color: hex(edges.color, base.edges.color),
      byAxis: bool(edges.byAxis, base.edges.byAxis),
      width: num(edges.width, 0.5, 8, base.edges.width),
      outline: num(edges.outline, 0, 12, base.edges.outline),
      stroke: oneOf(edges.stroke, STROKES, base.edges.stroke),
    },
    axes: {
      show: axes.show === null ? null : typeof axes.show === 'boolean' ? axes.show : base.axes.show,
      x: hexOrNull(axes.x, base.axes.x),
      y: hexOrNull(axes.y, base.axes.y),
      z: hexOrNull(axes.z, base.axes.z),
    },
    grid: { show: grid.show === null ? null : typeof grid.show === 'boolean' ? grid.show : base.grid.show },
    background: {
      color: hex(background.color, base.background.color),
      bottom: hexOrNull(background.bottom, base.background.bottom),
      paper: oneOf(background.paper, PAPERS, base.background.paper),
      ink: hex(background.ink, base.background.ink),
      picture: background.picture === undefined ? base.background.picture : readPicture(background.picture),
    },
    sky: {
      show: bool(sky.show, base.sky.show),
      color: hex(sky.color, base.sky.color),
      horizon: hex(sky.horizon, base.sky.horizon),
    },
    ground: {
      show: bool(ground.show, base.ground.show),
      color: hex(ground.color, base.ground.color),
      pattern: oneOf(ground.pattern, GROUND_PATTERNS, base.ground.pattern),
      opacity: num(ground.opacity, 0, 1, base.ground.opacity),
    },
    watermarks: Array.isArray(s.watermarks)
      ? s.watermarks.map(readWatermark).filter((w) => w !== null).slice(0, MAX_WATERMARKS)
      : base.watermarks,
    section: {
      color: hex(section.color, base.section.color),
      width: num(section.width, 1, 12, base.section.width),
      fill: hexOrNull(section.fill, base.section.fill),
    },
  }
}

/** `settings` over the object they were read from: members of `raw` this
 *  release does not know stay where they were. */
export function writeStyle(settings: StyleSettings, raw: unknown = null): Json {
  const merge = (mine: unknown, theirs: unknown): unknown => {
    if (!isObject(mine) || !isObject(theirs)) return mine
    const out: Json = { ...theirs }
    for (const [k, v] of Object.entries(mine)) out[k] = merge(v, theirs[k])
    return out
  }
  return merge(settings as unknown as Json, raw) as Json
}

/** Relative luminance (0..1) of a color as the eye reads it. */
export function luminance(color: Hex): number {
  const n = parseInt(color.slice(1), 16)
  const lin = (c: number): number => {
    const x = c / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}

export function mixHex(a: Hex, b: Hex, t: number): Hex {
  const p = (h: Hex, s: number): number => (parseInt(h.slice(1), 16) >> s) & 255
  const c = (s: number): string => Math.round(p(a, s) + (p(b, s) - p(a, s)) * t).toString(16).padStart(2, '0')
  return `#${c(16)}${c(8)}${c(0)}`
}

/** The color most of the view around the model has: what lines, handles and
 *  labels are read against. */
export function backdropColor(s: StyleSettings): Hex {
  if (s.ground.show) return mixHex(s.background.color, s.ground.color, s.ground.opacity)
  if (s.sky.show) return s.sky.horizon
  return s.background.bottom === null ? s.background.color : mixHex(s.background.color, s.background.bottom, 0.5)
}

/** The app theme whose handles and labels show up on this style. A
 *  luminance of 0.18 is halfway between black and white to the eye. */
export function styleTheme(s: StyleSettings): 'light' | 'dark' {
  return luminance(backdropColor(s)) >= 0.18 ? 'light' : 'dark'
}

/** The names of the pictures a style uses. */
export function styleImages(s: StyleSettings): string[] {
  const names = s.watermarks.map((w) => w.image)
  if (s.background.picture !== null) names.push(s.background.picture.image)
  return [...new Set(names)]
}
