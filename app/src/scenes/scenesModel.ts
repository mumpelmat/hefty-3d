/**
 * Scenes — the pure model layer (docs/design/scenes.md §3.3, §5).
 *
 * Everything here is a plain function over the JSON shapes the wasm
 * boundary speaks (`Scene.scenes_json()`, `scene_drift()`, camera/display
 * JSON) — no React, no wasm import, so it unit-tests with a plain string
 * and the UI components can `import type` from here without a loader.
 *
 * Property bitmask (`Scene.add_scene`'s `props` and every sibling): bit 1
 * camera, 2 hidden objects, 4 visible tags, 8 section plane, 16 display.
 */

import { plural, t } from '@lingui/core/macro'
import type { ClayView } from '../viewport/clayView'
import type { ShadowSettings } from '../shadows/shadowSettings'

export const PROP_CAMERA = 1
export const PROP_HIDDEN_NODES = 2
export const PROP_HIDDEN_TAGS = 4
export const PROP_SECTION = 8
export const PROP_DISPLAY = 16
export const PROP_ALL = PROP_CAMERA | PROP_HIDDEN_NODES | PROP_HIDDEN_TAGS | PROP_SECTION | PROP_DISPLAY

/** The five capturable properties, in the order the details view lists them. */
export type SceneProp = 'camera' | 'hiddenNodes' | 'hiddenTags' | 'section' | 'display'
// oxlint-disable-next-line lingui/no-unlocalized-strings -- scene property keys are identifiers
export const SCENE_PROPS: readonly SceneProp[] = ['camera', 'hiddenNodes', 'hiddenTags', 'section', 'display']
export const PROP_BIT: Record<SceneProp, number> = {
  camera: PROP_CAMERA,
  hiddenNodes: PROP_HIDDEN_NODES,
  hiddenTags: PROP_HIDDEN_TAGS,
  section: PROP_SECTION,
  display: PROP_DISPLAY,
}
/** UI labels per property (SPEC.md §1 "Captured properties"). */
export const PROP_LABEL: Record<SceneProp, string> = {
  // Getters resolve at read time so a language switch applies without a reload.
  get camera() { return t`Camera` },
  get hiddenNodes() { return t`Hidden objects` },
  get hiddenTags() { return t`Visible tags` },
  get section() { return t`Section plane` },
  get display() { return t`Display` },
}
/** What each property holds, for its tooltip. */
export const PROP_DETAIL: Record<SceneProp, string> = {
  get camera() { return t`where you look from, and perspective or parallel` },
  get hiddenNodes() { return t`which objects, groups, and components are hidden` },
  get hiddenTags() { return t`which tags show` },
  get section() { return t`which section planes cut` },
  get display() { return t`the style, shadows, faces and edges, clay, ambient occlusion, axes, grid, guides, and section plane frames` },
}

export interface CameraStateJson {
  projection: 'perspective' | 'parallel'
  fovDeg: number
  /** The height the view spans at `target`, meters (the parallel frustum's
   * height) — absent in a camera recorded before the field existed. */
  parallelHeight?: number
  /** The stored frame's width / height (a SketchUp scene camera's aspect
   * ratio) — present only when the camera holds one. The viewport fits the
   * frame into its window while this camera is shown (`CameraRig.setFrameAspect`). */
  aspectRatio?: number
  eye: [number, number, number]
  target: [number, number, number]
  up: [number, number, number]
}

/** How faces are drawn (`viewport/SceneRenderer`'s `RenderMode`). */
export type SceneRenderMode = 'shaded' | 'xray' | 'wireframe'

export interface DisplayStateJson {
  grid: boolean
  axes: boolean
  guides: boolean
  /** The render mode the Scene restores; absent on a Scene captured
   *  before Scenes kept it, which leaves the render mode alone. */
  render_mode?: SceneRenderMode
  /** Whether the Scene shows tangent edges; absent like `render_mode`. */
  tangent_edges?: boolean
  /** The clay view the Scene shows. Absent beside a `render_mode` it was
   *  off; absent without one, the Scene leaves it alone. */
  clay?: ClayView
  /** Three more switches, each absent like `render_mode`: ambient
   *  occlusion, the parts' own axes, and the frames of the section planes. */
  ambient_occlusion?: boolean
  part_axes?: boolean
  section_frames?: boolean
}

export interface SectionPlaneJson {
  origin: [number, number, number]
  /** Unit; points at the side the cut REMOVES (`sectionManager.ts`). */
  normal: [number, number, number]
  active: boolean
}

/** One Scene as the wasm boundary lists it (`Scene.scenes_json()`). */
export interface SceneEntry {
  sid: number
  name: string
  description: string
  /** Capture bitmask — see `PROP_*`. */
  props: number
  /** The Scene's own transition time in seconds; `null`/absent = the document's own. */
  transitionS?: number | null
  /** The Scene's own delay in seconds; `null`/absent = the document's own. */
  delayS?: number | null
  camera?: CameraStateJson
  display?: DisplayStateJson
  /** The look the Scene restores with its display property (`.skp` scene styles). */
  viewStyle?: ViewStyleJson
  /** The style the Scene shows: `null` is the app's own look; absent leaves
   *  the style alone. */
  style?: number | null
  /** The sun shadows the Scene shows: `null` is none; absent leaves them
   *  alone. */
  shadows?: ShadowSettings | null
  /** `null` = captured with no plane; absent = not captured. */
  section?: SectionPlaneJson | null
  /** The ids of the section planes the Scene turns on (section-planes.md);
   *  absent when its sections are not captured as a list. */
  sectionPlanes?: number[]
}

/** `Scene.scene_drift()`'s answer. */
export interface SceneDrift {
  camera: boolean
  hiddenNodes: boolean
  hiddenTags: boolean
  section: boolean
  display: boolean
  staleRefs: number
}

export function driftAny(d: SceneDrift | null): boolean {
  return d !== null && (d.camera || d.hiddenNodes || d.hiddenTags || d.section || d.display || d.staleRefs > 0)
}

export function hasProp(entry: SceneEntry, prop: SceneProp): boolean {
  return (entry.props & PROP_BIT[prop]) !== 0
}

function isTriple(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x))
}

export function parseCameraJson(v: unknown): CameraStateJson | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  if (o.projection !== 'perspective' && o.projection !== 'parallel') return undefined
  if (typeof o.fovDeg !== 'number' || !isTriple(o.eye) || !isTriple(o.target) || !isTriple(o.up)) return undefined
  const out: CameraStateJson = { projection: o.projection, fovDeg: o.fovDeg, eye: o.eye, target: o.target, up: o.up }
  if (typeof o.parallelHeight === 'number' && Number.isFinite(o.parallelHeight) && o.parallelHeight > 0) out.parallelHeight = o.parallelHeight
  if (typeof o.aspectRatio === 'number' && Number.isFinite(o.aspectRatio) && o.aspectRatio > 0) out.aspectRatio = o.aspectRatio
  return out
}

/** A document's view style as `view_style_json` gives it (kernel `ViewStyle`). */
export interface ViewStyleJson {
  background: [number, number, number]
  sky: [number, number, number] | null
  ground: [number, number, number] | null
  axes: boolean
  /** The style's own section cut outline (color, pixels) and the settings
   *  carried without being drawn; each present only when the document sets it. */
  sectionCutColor?: [number, number, number]
  sectionCutWidth?: number
  sectionFill?: boolean
  sectionFillColor?: [number, number, number]
  activeSectionColor?: [number, number, number]
  guidesColor?: [number, number, number]
  guidesHidden?: boolean
}

export function parseViewStyleJson(v: unknown): ViewStyleJson | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const rgb = (x: unknown): x is [number, number, number] =>
    Array.isArray(x) && x.length === 3 && x.every((c) => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 255)
  if (!rgb(o.background) || typeof o.axes !== 'boolean') return null
  if (!(o.sky === null || rgb(o.sky)) || !(o.ground === null || rgb(o.ground))) return null
  const style: ViewStyleJson = { background: o.background, sky: o.sky, ground: o.ground, axes: o.axes }
  if (rgb(o.sectionCutColor)) style.sectionCutColor = o.sectionCutColor
  if (typeof o.sectionCutWidth === 'number' && Number.isFinite(o.sectionCutWidth) && o.sectionCutWidth >= 0) {
    style.sectionCutWidth = o.sectionCutWidth
  }
  if (typeof o.sectionFill === 'boolean') style.sectionFill = o.sectionFill
  if (rgb(o.sectionFillColor)) style.sectionFillColor = o.sectionFillColor
  if (rgb(o.activeSectionColor)) style.activeSectionColor = o.activeSectionColor
  if (rgb(o.guidesColor)) style.guidesColor = o.guidesColor
  if (typeof o.guidesHidden === 'boolean') style.guidesHidden = o.guidesHidden
  return style
}

export function parseDisplayJson(v: unknown): DisplayStateJson | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  if (typeof o.grid !== 'boolean' || typeof o.axes !== 'boolean' || typeof o.guides !== 'boolean') return undefined
  const display: DisplayStateJson = { grid: o.grid, axes: o.axes, guides: o.guides }
  if (o.render_mode === 'shaded' || o.render_mode === 'xray' || o.render_mode === 'wireframe') {
    display.render_mode = o.render_mode
  }
  for (const key of ['tangent_edges', 'ambient_occlusion', 'part_axes', 'section_frames'] as const) {
    const on = o[key]
    if (typeof on === 'boolean') display[key] = on
  }
  if (o.clay === 'all' || o.clay === 'opaque_only') display.clay = o.clay
  return display
}

export function parseSectionJson(v: unknown): SectionPlaneJson | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  if (!isTriple(o.origin) || !isTriple(o.normal) || typeof o.active !== 'boolean') return undefined
  return { origin: o.origin, normal: o.normal, active: o.active }
}

/** One entry of `Scene.section_planes_json()` (section-planes.md). */
export interface SectionPlaneEntryJson extends SectionPlaneJson {
  id: number
  name: string
}

/** Parse `Scene.section_planes_json()`; malformed entries are dropped. */
export function parseSectionPlanesJson(v: unknown): SectionPlaneEntryJson[] {
  if (!Array.isArray(v)) return []
  const out: SectionPlaneEntryJson[] = []
  for (const e of v) {
    const plane = parseSectionJson(e)
    if (plane === undefined) continue
    const o = e as Record<string, unknown>
    if (typeof o.id !== 'number' || !Number.isInteger(o.id) || typeof o.name !== 'string') continue
    out.push({ ...plane, id: o.id, name: o.name })
  }
  return out
}

/** The document's section planes, read from the kernel; none when the
 *  read fails. */
export function readSectionPlanes(scene: { section_planes_json(): string }): SectionPlaneEntryJson[] {
  try {
    return parseSectionPlanesJson(JSON.parse(scene.section_planes_json()))
  } catch {
    return []
  }
}

/** The section planes a Scene shows, worked out without writing to the
 *  kernel (Shop Mode): the planes it turns on are active, every other one
 *  is off. A Scene without a list shows its one plane by value. */
export function sectionPlanesForScene(
  planes: readonly SectionPlaneEntryJson[],
  on: readonly number[] | undefined,
  section: SectionPlaneJson | null,
): (SectionPlaneJson & { id?: number; name?: string })[] {
  if (on === undefined) return section === null ? [] : [section]
  const set = new Set(on)
  return planes.map((p) => ({ ...p, active: set.has(p.id) }))
}

/**
 * Parse `Scene.scenes_json()`. Malformed entries are dropped rather than
 * thrown on — the kernel wrote this JSON, so a shape mismatch is a version
 * skew we would rather degrade on than crash the tray for.
 */
/** A timing in seconds: a finite, non-negative number, else `null` (the document's own). */
function parseSeconds(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

/**
 * Text typed into a timing field -> seconds. Blank = `null` (the document's
 * own); a finite non-negative number = that many seconds; anything else is
 * `undefined` (invalid: the field reverts).
 */
export function parseSecondsInput(text: string): number | null | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

export function parseScenesJson(json: string): SceneEntry[] {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const out: SceneEntry[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const o = item as Record<string, unknown>
    if (typeof o.sid !== 'number' || typeof o.name !== 'string' || typeof o.props !== 'number') continue
    const entry: SceneEntry = {
      sid: o.sid,
      name: o.name,
      description: typeof o.description === 'string' ? o.description : '',
      props: o.props,
    }
    entry.transitionS = parseSeconds(o.transitionS)
    entry.delayS = parseSeconds(o.delayS)
    const camera = parseCameraJson(o.camera)
    if (camera !== undefined) entry.camera = camera
    const display = parseDisplayJson(o.display)
    if (display !== undefined) entry.display = display
    const viewStyle = parseViewStyleJson(o.viewStyle)
    if (viewStyle !== null) entry.viewStyle = viewStyle
    if (o.style === null || typeof o.style === 'number') entry.style = o.style
    if ('shadows' in o) entry.shadows = o.shadows as ShadowSettings | null
    if ('section' in o) {
      if (o.section === null) entry.section = null
      else {
        const section = parseSectionJson(o.section)
        if (section !== undefined) entry.section = section
      }
    }
    if (Array.isArray(o.sectionPlanes) && o.sectionPlanes.every((id) => typeof id === 'number' && Number.isInteger(id))) {
      entry.sectionPlanes = o.sectionPlanes as number[]
    }
    out.push(entry)
  }
  return out
}

export function parseDriftJson(json: string): SceneDrift | null {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  const flag = (k: string): boolean => o[k] === true
  return {
    camera: flag('camera'),
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- scene property key
    hiddenNodes: flag('hiddenNodes'),
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- scene property key
    hiddenTags: flag('hiddenTags'),
    section: flag('section'),
    display: flag('display'),
    staleRefs: typeof o.staleRefs === 'number' ? o.staleRefs : 0,
  }
}

/** Index of `sid` in `entries`, or -1. */
export function sceneIndex(entries: readonly SceneEntry[], sid: number): number {
  return entries.findIndex((e) => e.sid === sid)
}

/**
 * The Scene after `activeSid` in tab order (wrapping), or the first when
 * none is active; `null` when there are no Scenes. `dir` −1 = previous.
 */
export function neighborScene(entries: readonly SceneEntry[], activeSid: number | null, dir: 1 | -1): SceneEntry | null {
  if (entries.length === 0) return null
  const i = activeSid === null ? -1 : sceneIndex(entries, activeSid)
  if (i < 0) return dir === 1 ? entries[0] : entries[entries.length - 1]
  return entries[(i + dir + entries.length) % entries.length]
}

/** The auto-name Add Scene uses when the kernel is unavailable (mirrors `next_scene_name`). */
export function nextSceneName(entries: readonly SceneEntry[]): string {
  const taken = new Set(entries.map((e) => e.name))
  for (let n = 1; ; n++) {
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- mirrors the kernel's English next_scene_name; the name is stored verbatim in the document
    const candidate = `Scene ${n}`
    if (!taken.has(candidate)) return candidate
  }
}

/** Copy strings (SPEC.md §5). */
export const SCENE_COPY = {
  duplicateName: (name: string) => t`A Scene named "${name}" already exists.`,
  deleteTitle: (name: string) => t`Delete "${name}"?`,
  get deleteBody() { return t`Deleting a Scene can't be undone.` },
  staleRefs: (n: number) =>
    plural(n, {
      one: '# captured object no longer exists.',
      other: '# captured objects no longer exist.',
    }),
  get emptyState() { return t`No Scenes yet. Add Scene saves the current camera, visibility, and section cut.` },
  get descriptionPlaceholder() { return t`Add a description — it shows on the phone.` },
  get shownDot() { return t`The view shows this Scene.` },
  get driftedDot() { return t`Reset — go back to the view this Scene saved.` },
  get updateTooltip() { return t`Update Scene — save the view as it is now in it.` },
} as const
