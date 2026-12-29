/**
 * View settings — module-level singletons for the Settings ▸ View pane.
 *
 * Five small per-person preferences about how the viewport feels:
 *   - zoom wheel speed   (five stops, Slow to Fast; the middle is today's speed)
 *   - smooth camera      (animated camera moves and orbit inertia, default on)
 *   - show tool hints    (the text that follows the pointer, default on)
 *   - show tool pointer  (the tool-shaped cursor icon, default on)
 *   - Measurements box position (top right or bottom right, default top right)
 *
 * Every default is today's behavior, so nothing changes until someone picks.
 *
 * Persistence + cross-window sync mirrors settings/theme.ts exactly, once per
 * setting (a small factory below keeps the five copies identical):
 *   - Persisted to localStorage under `hew.settings.<name>`.
 *   - Under Tauri, separate webview windows (main + Settings) do NOT share a
 *     `storage` event, so changes are ALSO broadcast via the same
 *     'settings-changed' Tauri global event the other settings use, each with
 *     its own payload key so every listener coexists on one channel.
 *   - The browser 'storage' event covers same-origin web tabs.
 */

import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { isTauri } from '../io/fileHost'
import { sessionRenderProfile } from '../viewport/gpuCapability'
import type { ReflectionQuality, ReflectionSettings } from '../viewport/sceneReflections'

export interface ViewSetting<T> {
  get(): T
  set(next: T): void
  subscribe(cb: (value: T) => void): () => void
}

export function makeSetting<T>(
  storageKey: string,
  payloadKey: string,
  fallback: T,
  parse: (raw: unknown) => T | undefined,
  serialize: (value: T) => string,
): ViewSetting<T> {
  function loadInitial(): T {
    try {
      const parsed = parse(localStorage.getItem(storageKey))
      if (parsed !== undefined) return parsed
    } catch {
      /* ignore — privacy mode / unavailable storage */
    }
    return fallback
  }

  let current: T = loadInitial()
  const subscribers = new Set<(value: T) => void>()
  let tauriEmit: ((event: string, payload?: unknown) => Promise<void>) | null = null

  function notify(): void {
    for (const cb of subscribers) cb(current)
  }

  function broadcastTauri(value: T): void {
    if (!isTauri) return
    if (tauriEmit !== null) {
      tauriEmit('settings-changed', { [payloadKey]: value }).catch(() => { /* ignore */ })
      return
    }
    import('@tauri-apps/api/event').then(({ emit }) => {
      tauriEmit = emit
      return emit('settings-changed', { [payloadKey]: value })
    }).catch(() => { /* ignore */ })
  }

  function applyExternal(next: T | undefined): void {
    if (next === undefined || next === current) return
    current = next
    notify()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (ev) => {
      if (ev.key !== storageKey) return
      applyExternal(parse(ev.newValue))
    })

    if (isTauri) {
      import('@tauri-apps/api/event').then(({ listen }) => {
        return listen<Record<string, unknown>>('settings-changed', (event) => {
          const payload = event.payload
          if (payload === null || typeof payload !== 'object' || !(payloadKey in payload)) return
          applyExternal(parse(payload[payloadKey]))
        })
      }).catch(() => { /* ignore */ })
    }
  }

  return {
    get: () => current,
    set(next: T): void {
      current = next
      try {
        localStorage.setItem(storageKey, serialize(next))
      } catch {
        /* ignore quota / privacy-mode errors */
      }
      notify()
      broadcastTauri(next)
    },
    subscribe(cb: (value: T) => void): () => void {
      subscribers.add(cb)
      return () => subscribers.delete(cb)
    },
  }
}

/** Parses a persisted/broadcast boolean given as 'true'/'false' or a real boolean. */
export function parseBool(raw: unknown): boolean | undefined {
  if (raw === true || raw === 'true') return true
  if (raw === false || raw === 'false') return false
  return undefined
}

// ---------------------------------------------------------------------------
// Zoom wheel speed
// ---------------------------------------------------------------------------

/** Multipliers on the wheel dolly step, Slow to Fast. The middle (1) is today's speed. */
export const ZOOM_WHEEL_FACTORS = [0.5, 0.71, 1, 1.41, 2] as const
/** Index of the default (today's speed) stop. */
export const DEFAULT_ZOOM_WHEEL_STOP = 2
export const ZOOM_WHEEL_LABELS: readonly MessageDescriptor[] = [msg`Slow`, msg`Slower`, msg`Normal`, msg`Faster`, msg`Fast`]

function parseStop(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isInteger(n) && n >= 0 && n < ZOOM_WHEEL_FACTORS.length ? n : undefined
}

const zoomWheelStop = makeSetting<number>(
  'hew.settings.zoomWheelSpeed', 'zoomWheelSpeed', DEFAULT_ZOOM_WHEEL_STOP, parseStop, String,
)
/** The chosen wheel-speed stop, 0 (Slow) to 4 (Fast). */
export const getZoomWheelStop = zoomWheelStop.get
export const setZoomWheelStop = zoomWheelStop.set
export const subscribeZoomWheelStop = zoomWheelStop.subscribe

/** The multiplier for a stop (out-of-range stops clamp to the default). */
export function zoomWheelFactor(stop: number): number {
  return ZOOM_WHEEL_FACTORS[stop] ?? ZOOM_WHEEL_FACTORS[DEFAULT_ZOOM_WHEEL_STOP]
}

/**
 * The value for OrbitControls' `zoomSpeed` (its default, 1, is today's
 * speed): the wheel dolly step is scaled by this.
 */
export function getZoomWheelSpeed(): number {
  return zoomWheelFactor(zoomWheelStop.get())
}

// ---------------------------------------------------------------------------
// Smooth camera
// ---------------------------------------------------------------------------

const smoothCamera = makeSetting<boolean>(
  'hew.settings.smoothCamera', 'smoothCamera', true, parseBool, String,
)
export const getSmoothCamera = smoothCamera.get
export const setSmoothCamera = smoothCamera.set
export const subscribeSmoothCamera = smoothCamera.subscribe

/**
 * Whether a camera move should animate. Off when the requested duration is
 * zero, the OS asks for reduced motion, or Smooth camera moves is off (which
 * wins over the Scene Transitions menu check).
 */
export function shouldAnimateCamera(durationMs: number, reducedMotion: boolean, smooth: boolean): boolean {
  return durationMs > 0 && !reducedMotion && smooth
}

/** Whether orbit/pan inertia (the coasting tail after a drag) is on. */
export function inertiaEnabled(preciseOrbitHeld: boolean, smooth: boolean): boolean {
  return smooth && !preciseOrbitHeld
}

// ---------------------------------------------------------------------------
// Cursor hints
// ---------------------------------------------------------------------------

const showToolHints = makeSetting<boolean>(
  'hew.settings.showToolHints', 'showToolHints', true, parseBool, String,
)
export const getShowToolHints = showToolHints.get
export const setShowToolHints = showToolHints.set
export const subscribeShowToolHints = showToolHints.subscribe

const showToolPointer = makeSetting<boolean>(
  'hew.settings.showToolPointer', 'showToolPointer', true, parseBool, String,
)
export const getShowToolPointer = showToolPointer.get
export const setShowToolPointer = showToolPointer.set
export const subscribeShowToolPointer = showToolPointer.subscribe

/** The CSS cursor used when the tool-shaped pointer is switched off. */
export const PLAIN_CURSOR = 'default'

/** The canvas cursor: the tool-shaped one, or the plain arrow when that is off. */
export function resolveToolCursor(showPointer: boolean, toolCursor: () => string): string {
  return showPointer ? toolCursor() : PLAIN_CURSOR
}

/** Cursor overrides that outrank the tool cursor while they last. */
export interface TransientCursorState {
  shiftPan: boolean
  shiftFov: boolean
  fovDrag: boolean
  eyedropper: boolean
}

/**
 * Whether flipping the pointer setting may repaint the tool cursor right now.
 * Not while a transient cursor (Shift-pan, Shift-fov, a fov drag, the paint
 * eyedropper) is live: that gesture's own writer restores through the same
 * setting-aware pipeline when it ends.
 */
export function mayReapplyToolCursor(t: TransientCursorState): boolean {
  return !(t.shiftPan || t.shiftFov || t.fovDrag || t.eyedropper)
}

// ---------------------------------------------------------------------------
// Measurements box position
// ---------------------------------------------------------------------------

export type MeasurementsPosition = 'top-right' | 'bottom-right'

function parsePosition(raw: unknown): MeasurementsPosition | undefined {
  return raw === 'top-right' || raw === 'bottom-right' ? raw : undefined
}

const measurementsPosition = makeSetting<MeasurementsPosition>(
  'hew.settings.measurementsPosition', 'measurementsPosition', 'bottom-right', parsePosition, (v) => v,
)
export const getMeasurementsPosition = measurementsPosition.get
export const setMeasurementsPosition = measurementsPosition.set
export const subscribeMeasurementsPosition = measurementsPosition.subscribe

// ---------------------------------------------------------------------------
// Part axes
// ---------------------------------------------------------------------------

/** View ▸ Part Axes: draw the frame of the selected or edited component. */
const showPartAxes = makeSetting<boolean>(
  'hew.settings.showPartAxes', 'showPartAxes', false, parseBool, String,
)
export const getShowPartAxes = showPartAxes.get
export const setShowPartAxes = showPartAxes.set
export const subscribeShowPartAxes = showPartAxes.subscribe

// ---------------------------------------------------------------------------
// Realistic materials
// ---------------------------------------------------------------------------

/** View ▸ Realistic Materials. `null` is "never chosen", which follows the GPU. */
const realisticMaterials = makeSetting<boolean | null>(
  'hew.settings.realisticMaterials', 'realisticMaterials', null, parseBool, String,
)
/** The stored choice, or `null`; what draws is `currentRealisticMaterials`. */
export const getRealisticMaterials = realisticMaterials.get
export const setRealisticMaterials: (on: boolean) => void = realisticMaterials.set
export const subscribeRealisticMaterials = realisticMaterials.subscribe

/** A stored choice wins; with none, on for a hardware GPU and off for a
 *  software rasterizer or no WebGL at all. */
export function resolveRealisticMaterials(stored: boolean | null, software: boolean): boolean {
  return stored ?? !software
}

/** Whether this window draws realistic materials right now. */
export function currentRealisticMaterials(): boolean {
  return resolveRealisticMaterials(realisticMaterials.get(), sessionRenderProfile().software)
}

// ---------------------------------------------------------------------------
// Reflections of the model
// ---------------------------------------------------------------------------

export const MAX_REFLECTION_MIRRORS = 6
export const MAX_REFLECTION_DEPTH = 4
/** The distances a reflection may see, in meters; 0 is everything. */
export const REFLECTION_REACHES = [2, 5, 10, 25, 50, 0] as const

/** What a machine starts with: the model is reflected, and frames that take
 *  too long make reflections coarser by themselves. */
export const DEFAULT_REFLECTIONS: ReflectionSettings = { scene: true, quality: 'auto', mirrors: 3, depth: 2, reach: 0 }

const QUALITIES: readonly ReflectionQuality[] = ['auto', 'low', 'medium', 'high']

/** Every member held to its range, the default for one that cannot be read;
 *  undefined when nothing is stored. */
export function readReflections(raw: unknown): ReflectionSettings | undefined {
  if (raw === null || raw === undefined) return undefined
  let v: Partial<Record<keyof ReflectionSettings, unknown>> = {}
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (typeof parsed === 'object' && parsed !== null) v = parsed
  } catch {
    // Not JSON: the defaults.
  }
  const d = DEFAULT_REFLECTIONS
  const whole = (n: unknown, lo: number, hi: number, fallback: number): number =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback
  return {
    scene: typeof v.scene === 'boolean' ? v.scene : d.scene,
    quality: QUALITIES.find((q) => q === v.quality) ?? d.quality,
    mirrors: whole(v.mirrors, 1, MAX_REFLECTION_MIRRORS, d.mirrors),
    depth: whole(v.depth, 1, MAX_REFLECTION_DEPTH, d.depth),
    reach: REFLECTION_REACHES.find((r) => r === v.reach) ?? d.reach,
  }
}

/** Settings ▸ View ▸ Reflections. Used while Realistic Materials is on. */
const reflections = makeSetting<ReflectionSettings>(
  'hew.settings.reflections', 'reflections', DEFAULT_REFLECTIONS, readReflections, (v) => JSON.stringify(v),
)
export const getReflections = reflections.get
export const setReflections = reflections.set
export const subscribeReflections = reflections.subscribe

// ---------------------------------------------------------------------------
// Outliner sort
// ---------------------------------------------------------------------------

/** How the Outliner orders the rows at each level. */
export type OutlinerSort = 'document' | 'name' | 'kind'

export const OUTLINER_SORT_LABELS: Record<OutlinerSort, MessageDescriptor> = {
  document: msg`Document order`,
  name: msg`Name`,
  kind: msg`Kind`,
}

function parseOutlinerSort(raw: unknown): OutlinerSort | undefined {
  return raw === 'document' || raw === 'name' || raw === 'kind' ? raw : undefined
}

const outlinerSort = makeSetting<OutlinerSort>(
  'hew.settings.outlinerSort', 'outlinerSort', 'document', parseOutlinerSort, (v) => v,
)
export const getOutlinerSort = outlinerSort.get
export const setOutlinerSort = outlinerSort.set
export const subscribeOutlinerSort = outlinerSort.subscribe

// ---------------------------------------------------------------------------
// Icons of the tool rail and the display bar
// ---------------------------------------------------------------------------

/** Three-color icons (`tools/colorIcons.ts`) or the one-color symbols. */
export type IconColors = 'color' | 'single'
export type IconSize = 'normal' | 'large'

const iconColors = makeSetting<IconColors>(
  'hew.settings.iconColors', 'iconColors', 'color', (raw) => (raw === 'color' || raw === 'single' ? raw : undefined), (v) => v,
)
export const getIconColors = iconColors.get
export const setIconColors = iconColors.set
export const subscribeIconColors = iconColors.subscribe

const iconSize = makeSetting<IconSize>(
  'hew.settings.iconSize', 'iconSize', 'normal', (raw) => (raw === 'normal' || raw === 'large' ? raw : undefined), (v) => v,
)
export const getIconSize = iconSize.get
export const setIconSize = iconSize.set
export const subscribeIconSize = iconSize.subscribe
