/**
 * useShadows — the document's sun shadows for the app: what they are, and
 * every change to them against the kernel and the viewport. The Shadows
 * section, the menu, the display bar and the Scenes go through this one
 * object.
 *
 * A dragged slider shows at once, in a coarser shadow, and reaches the
 * document when it comes to rest, so a drag is one write.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { firstShadows, parseShadows, sunLight, type ShadowSettings, type SunLight } from './shadowSettings'

/** The slice of the wasm Scene that holds them. */
export interface ShadowsScene {
  shadows_json?(): string | undefined
  set_shadows_json?(json?: string | null): void
}

export interface ShadowsController {
  /** null in a document that has never used shadows. */
  settings: ShadowSettings | null
  on: boolean
  toggle(): void
  /** `resting: false` while a slider is dragged. */
  change(next: ShadowSettings, resting?: boolean): void
  /** Store a pending change now. */
  flush(): void
  /** Read them again: a Scene may have changed them. */
  refresh(): void
}

interface Deps {
  scene: ShadowsScene | null
  /** Goes up when the document is another one. */
  docGeneration: number
  locale: string
  show(light: SunLight | null, coarse: boolean): void
  markDirty(): void
  onError(err: unknown): void
}

/** Milliseconds without a further change after which one is stored. */
const REST_MS = 350

export function useShadows(deps: Deps): ShadowsController {
  const { scene, docGeneration } = deps
  const depsRef = useRef(deps)
  depsRef.current = deps
  const [rev, setRev] = useState(0)
  const refresh = useCallback(() => setRev((r) => r + 1), [])
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the counters say when the scene's answer may differ
  const stored = useMemo(() => parseShadows(scene?.shadows_json?.()), [scene, docGeneration, rev])
  const [draft, setDraft] = useState<ShadowSettings | null>(null)
  const draftRef = useRef<ShadowSettings | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settings = draft ?? stored
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const drop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    draftRef.current = null
    setDraft(null)
  }, [])

  const store = useCallback((next: ShadowSettings) => {
    drop()
    const s = depsRef.current.scene
    if (s === null) return
    try {
      s.set_shadows_json?.(JSON.stringify(next))
      depsRef.current.markDirty()
    } catch (err) {
      depsRef.current.onError(err)
    }
    refresh()
  }, [drop, refresh])

  const flush = useCallback(() => {
    if (draftRef.current !== null) store(draftRef.current)
  }, [store])

  const change = useCallback((next: ShadowSettings, resting = true) => {
    if (resting) {
      store(next)
      return
    }
    draftRef.current = next
    setDraft(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(flush, REST_MS)
  }, [flush, store])

  // A change to the last document must not land in the next one.
  useEffect(() => drop, [docGeneration, drop])

  const toggle = useCallback(() => {
    const s = settingsRef.current
    change(s === null ? firstShadows(new Date().getFullYear(), depsRef.current.locale) : { ...s, on: !s.on })
  }, [change])

  // What the viewport shows follows the document, whoever changed it.
  const shown = JSON.stringify(sunLight(settings))
  const coarse = draft !== null
  useEffect(() => {
    depsRef.current.show(JSON.parse(shown) as SunLight | null, coarse)
  }, [shown, coarse, scene, docGeneration])

  return { settings, on: settings?.on === true, toggle, change, flush, refresh }
}
