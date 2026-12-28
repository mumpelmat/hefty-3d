/**
 * useStyles — the document's styles for the app: the list, the active one,
 * and every change to them against the kernel and the viewport. The Styles
 * panel, the Scenes and a loaded document all go through this one object.
 *
 * A change shows at once and reaches the document a moment later, when the
 * slider or color picker comes to rest (`change`), so a drag is one write.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { StyleSettings } from './styleSettings'
import { DEFAULT_STYLE, readStyle, writeStyle } from './styleSettings'
import { builtinSettings, builtinStyle, type BuiltinStyle } from './builtinStyles'
import { builtinPicture } from './builtinPictures'
import type { PictureSource } from '../viewport/styleView'
import { parseViewStyleJson } from '../scenes/scenesModel'

/** The slice of the wasm Scene that holds styles. */
export interface StylesScene {
  styles_json(): string
  scenes_json(): string
  view_style_json(): string | undefined
  add_style(name: string, settingsJson: string): number
  update_style(id: number, name?: string | null, settingsJson?: string | null): void
  remove_style(id: number): void
  set_active_style(id?: number | null): void
  add_style_image(bytes: Uint8Array): string
  style_image_bytes(name: string): Uint8Array | undefined
  insert_style_item(bytes: Uint8Array): number | undefined
  extract_style_item(id: number, metaJson?: string | null): Uint8Array
}

export interface StyleEntry {
  id: number
  name: string
  /** As the document holds it, members of a later release included. */
  raw: Record<string, unknown>
  settings: StyleSettings
}

export interface StylesController {
  entries: StyleEntry[]
  active: StyleEntry | null
  /** Where the active style came from, when that was a preset. */
  origin: BuiltinStyle | null
  /** Whether the active style differs from its preset. */
  changed: boolean
  /** The look the file came with (a SketchUp file's own style), until it is
   *  taken; it is offered and never shown by itself. */
  fromFile: StyleSettings | null
  takeFromFile(name: string): void
  /** Draw in a style of the document, or (null) in Hew's own look. */
  activate(id: number | null): void
  /** Take a preset into the document, named in the app's language, and draw
   *  in it. One that is there already, unchanged, is taken again. */
  takeBuiltin(style: BuiltinStyle, name: string): void
  /** The same for a Library item. */
  takeItem(bytes: Uint8Array): boolean
  /** Change the active style. Shows at once, stored when it rests. With
   *  `view`, go to the view of its picture too. */
  change(next: StyleSettings, view?: boolean): void
  /** Store a pending change now. */
  flush(): void
  /** Back to the preset the active style came from. */
  reset(): void
  rename(id: number, name: string): void
  duplicate(id: number): void
  /** Add a style in the app's plain look, to be changed, and draw in it. */
  create(name: string): void
  remove(id: number): void
  /** The styles nothing draws in: not the one in use, and no Scene's. */
  unused(): StyleEntry[]
  /** Remove them. */
  removeUnused(): void
  /** Add a picture and answer with its name, or null when it is none. */
  addImage(file: Blob): Promise<string | null>
  /** Read the list again: a Scene or an undo may have changed it. */
  refresh(): void
  pictures: PictureSource
}

interface Deps {
  scene: StylesScene | null
  /** Goes up when the document is another one. */
  docGeneration: number
  docRev: number
  /** Show a style in the viewport. */
  show(style: StyleSettings | null, pictures: PictureSource): void
  /** The person chose a style: a picture in it is seen from its own view. */
  viewPicture?(): void
  markDirty(): void
  onError(err: unknown): void
}

/** Milliseconds without a further change after which one is stored. */
const REST_MS = 350
/** The member of the settings that names the preset a style came from. */
const ORIGIN = 'origin'
/** Its value for the look the file came with. */
const FROM_FILE = 'file'

/** What a document's view style (a SketchUp file's) says, as settings. */
function fileStyle(scene: StylesScene | null): StyleSettings | null {
  try {
    const json = scene?.view_style_json()
    const v = json === undefined ? null : parseViewStyleJson(JSON.parse(json))
    if (v === null) return null
    const hex = (c: readonly number[]): string => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`
    return readStyle({
      axes: { show: v.axes },
      background: { color: hex(v.background) },
      sky: v.sky === null ? {} : { show: true, color: hex(v.sky), horizon: hex(v.background) },
      ground: v.ground === null ? {} : { show: true, color: hex(v.ground) },
      section: {
        ...(v.sectionCutColor !== undefined ? { color: hex(v.sectionCutColor) } : {}),
        ...(v.sectionCutWidth !== undefined ? { width: v.sectionCutWidth } : {}),
        ...(v.sectionFill === true && v.sectionFillColor !== undefined ? { fill: hex(v.sectionFillColor) } : {}),
      },
    })
  } catch {
    return null
  }
}

function read(scene: StylesScene | null): { active: number | null; entries: StyleEntry[] } {
  if (scene === null) return { active: null, entries: [] }
  try {
    const v = JSON.parse(scene.styles_json()) as { active: number | null; styles: { id: number; name: string; settings: Record<string, unknown> }[] }
    return { active: v.active, entries: v.styles.map((s) => ({ id: s.id, name: s.name, raw: s.settings, settings: readStyle(s.settings) })) }
  } catch {
    return { active: null, entries: [] }
  }
}

/** A picture as PNG or JPEG bytes. Anything else the browser can read (a
 *  WebP, a HEIC in Safari) is written anew. */
async function asPngOrJpeg(file: Blob): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const png = bytes[0] === 0x89 && bytes[1] === 0x50
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (png || jpg) return bytes
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d')?.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    return blob === null ? null : new Uint8Array(await blob.arrayBuffer())
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function useStyles(deps: Deps): StylesController {
  const { scene, docGeneration, docRev } = deps
  const depsRef = useRef(deps)
  depsRef.current = deps
  const [rev, setRev] = useState(0)
  const refresh = useCallback(() => setRev((r) => r + 1), [])
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the counters say when the scene's answer may differ
  const stored = useMemo(() => read(scene), [scene, docGeneration, docRev, rev])
  /** The style about to show was chosen by the person: its picture is seen
   *  from its own view. */
  const chosen = useRef(false)
  /** A change not stored yet. */
  const [draft, setDraft] = useState<{ id: number; settings: StyleSettings } | null>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const entries = useMemo(
    () => (draft === null ? stored.entries : stored.entries.map((e) => (e.id === draft.id ? { ...e, settings: draft.settings } : e))),
    [stored, draft],
  )
  const active = entries.find((e) => e.id === stored.active) ?? null

  const pictures = useCallback<PictureSource>(async (name) => {
    const own = builtinPicture(name)
    if (own !== null) return own
    const bytes = depsRef.current.scene?.style_image_bytes(name)
    return bytes === undefined ? null : new Blob([bytes as BlobPart])
  }, [])

  // What the viewport shows follows the active style, whoever set it.
  const shown = active === null ? null : JSON.stringify(active.settings)
  useEffect(() => {
    depsRef.current.show(active?.settings ?? null, pictures)
    if (chosen.current && active?.settings.background.picture?.camera != null) depsRef.current.viewPicture?.()
    chosen.current = false
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `shown` is the active style's settings as text
  }, [shown, docGeneration, scene, pictures])

  /** Run a change against the kernel; true when it went through. */
  const edit = useCallback((change: (scene: StylesScene) => void): boolean => {
    const s = depsRef.current.scene
    if (s === null) return false
    try {
      change(s)
    } catch (err) {
      depsRef.current.onError(err)
      refresh()
      return false
    }
    depsRef.current.markDirty()
    refresh()
    return true
  }, [refresh])

  const storedRef = useRef(stored)
  storedRef.current = stored
  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    const d = draftRef.current
    if (d === null) return
    draftRef.current = null
    setDraft(null)
    const entry = storedRef.current.entries.find((e) => e.id === d.id)
    if (entry === undefined) return
    edit((s) => s.update_style(d.id, undefined, JSON.stringify(writeStyle(d.settings, entry.raw))))
  }, [edit])
  // A change to the last document must not land in the next one, whose
  // styles may have the same ids.
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    draftRef.current = null
    setDraft(null)
  }, [docGeneration])

  const change = useCallback((settings: StyleSettings, view = false) => {
    const id = storedRef.current.active
    if (id === null) return
    chosen.current ||= view
    draftRef.current = { id, settings }
    setDraft(draftRef.current)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(flush, REST_MS)
  }, [flush])

  const activate = useCallback((id: number | null) => {
    flush()
    if (id === storedRef.current.active) {
      depsRef.current.viewPicture?.()
      return
    }
    chosen.current = true
    edit((s) => s.set_active_style(id))
  }, [edit, flush])

  const takeBuiltin = useCallback((style: BuiltinStyle, name: string) => {
    flush()
    const raw = { ...writeStyle(builtinSettings(style)), [ORIGIN]: `builtin:${style.id}` }
    const same = storedRef.current.entries.find((e) => JSON.stringify(readStyle(e.raw)) === JSON.stringify(builtinSettings(style)) && e.raw[ORIGIN] === raw[ORIGIN])
    if (same !== undefined && same.id === storedRef.current.active) {
      depsRef.current.viewPicture?.()
      return
    }
    chosen.current = true
    edit((s) => s.set_active_style(same?.id ?? s.add_style(name, JSON.stringify(raw))))
  }, [edit, flush])

  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the counters say when the scene's answer may differ
  const offered = useMemo(() => fileStyle(scene), [scene, docGeneration, docRev, rev])
  const fromFile = stored.entries.some((e) => e.raw[ORIGIN] === FROM_FILE) ? null : offered
  const takeFromFile = useCallback((name: string) => {
    flush()
    const own = fileStyle(depsRef.current.scene)
    if (own !== null) edit((s) => s.set_active_style(s.add_style(name, JSON.stringify({ ...writeStyle(own), [ORIGIN]: FROM_FILE }))))
  }, [edit, flush])

  const takeItem = useCallback((bytes: Uint8Array): boolean => {
    flush()
    let found = false
    chosen.current = true
    edit((s) => {
      const id = s.insert_style_item(bytes)
      if (id === undefined) return
      found = true
      s.set_active_style(id)
    })
    return found
  }, [edit, flush])

  const originOf = (e: StyleEntry | null): BuiltinStyle | null => {
    const from = e?.raw[ORIGIN]
    return typeof from === 'string' && from.startsWith('builtin:') ? builtinStyle(from.slice(8)) : null
  }
  const origin = originOf(active)
  const changed = active !== null && origin !== null && shown !== JSON.stringify(builtinSettings(origin))

  const reset = useCallback(() => {
    const e = storedRef.current.entries.find((x) => x.id === storedRef.current.active) ?? null
    const from = originOf(e)
    if (from === null) return
    change(builtinSettings(from))
    flush()
  }, [change, flush])

  const rename = useCallback((id: number, name: string) => {
    if (name.trim() === '' || storedRef.current.entries.find((e) => e.id === id)?.name === name.trim()) return
    edit((s) => s.update_style(id, name, undefined))
  }, [edit])

  const create = useCallback((name: string) => {
    flush()
    edit((s) => s.set_active_style(s.add_style(name, JSON.stringify(writeStyle(DEFAULT_STYLE)))))
  }, [edit, flush])

  const duplicate = useCallback((id: number) => {
    flush()
    const e = read(depsRef.current.scene).entries.find((x) => x.id === id)
    if (e === undefined) return
    edit((s) => s.set_active_style(s.add_style(e.name, JSON.stringify(e.raw))))
  }, [edit, flush])

  const remove = useCallback((id: number) => {
    if (draftRef.current?.id === id) {
      draftRef.current = null
      setDraft(null)
    }
    edit((s) => s.remove_style(id))
  }, [edit])

  const unused = useCallback((): StyleEntry[] => {
    const { scene: s } = depsRef.current
    if (s === null) return []
    const scenes = JSON.parse(s.scenes_json()) as { style?: number | null }[]
    const kept = new Set(scenes.map((x) => x.style))
    const now = read(s)
    return now.entries.filter((e) => e.id !== now.active && !kept.has(e.id))
  }, [])

  const removeUnused = useCallback(() => {
    flush()
    const gone = unused()
    if (gone.length > 0) edit((s) => { for (const e of gone) s.remove_style(e.id) })
  }, [edit, flush, unused])

  const addImage = useCallback(async (file: Blob): Promise<string | null> => {
    const bytes = await asPngOrJpeg(file)
    const s = depsRef.current.scene
    if (bytes === null || s === null) return null
    try {
      return s.add_style_image(bytes)
    } catch {
      return null
    }
  }, [])

  return {
    entries, active, fromFile, takeFromFile, origin, changed, activate, takeBuiltin, takeItem, change, flush, reset, rename, duplicate, create, remove, unused, removeUnused, addImage, refresh, pictures,
  }
}
