/**
 * MaterialPalette — the Materials section of the tray.
 *
 * On top the overview: the document's materials as small tiles, named by
 * their tooltip, with a filter and a "+" that makes one from a color, from a
 * picture, or from the Library. A click makes a tile current and picks up
 * the Paint tool; a double-click goes to its name.
 *
 * Below, on a surface of its own, the current material (`EditSection`): its
 * name, Duplicate, Delete and Save to Library, and what can be set on it.
 * Only what has an effect on this material is there: a color has no tile
 * size, a picture shows its tint once Colorize is on, and the Default
 * swatch, which is no material, has nothing to set.
 *
 * Every edit is one undo step: the sliders and the color well commit on
 * release. Adding a material is none, as everywhere (`insert_palette`).
 */

import { readTextureSize, unreadableEntry } from '../tools/typedEntry'
import { kernelErrorMessage, parseKernelErrorCode } from '../kernelErrors'
import { useEffect, useRef, useState } from 'react'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { Scene as WasmScene } from '../wasm/loader'
import { MATERIAL_SENTINEL } from '../tools/PaintTool'
import { libraryStore } from '../io/libraryStore'
import { isComposingKey } from '../input/keyboard'
import { compareNames } from './nameSort'
import { pulseBusy } from '../api/busyState'
import { swatchSheen } from './swatchSheen'
import { AddButton, EditSection, IconButton, NameField, type AddChoice } from './collectionParts'
import { tipProps } from './QuickTips'
import { copyName } from '../materials/copyName'
import copySvg from '@material-symbols/svg-400/outlined/content_copy.svg?raw'
import deleteSvg from '@material-symbols/svg-400/outlined/delete.svg?raw'
import saveSvg from '@material-symbols/svg-400/outlined/library_add.svg?raw'
import { useBusyReason } from './busyReason'

interface Props {
  scene: WasmScene
  docRev: number
  /** Document-load generation from App — a change means a NEW document, so
   *  the handle-keyed thumbnail cache (whose keys collide across loads) must
   *  be revoked and rebuilt. Optional (defaults 0) for tests that don't
   *  exercise cross-load behavior. */
  docGeneration?: number
  currentMaterialId: bigint
  /** Bumped by App when something outside the palette (Object Info's
   *  Materials row) selects `currentMaterialId` and wants it scrolled into
   *  view even though the selection did not change. */
  revealNonce?: number
  /** The user picked a swatch — make it current AND pick up the Paint tool. */
  onSelectMaterial: (id: bigint) => void
  /** A material was just added — make it current, but do NOT switch tools (the
   * user may be building a palette, not ready to paint). */
  onMaterialCreated: (id: bigint) => void
  onDocumentChanged: () => void
  onAlphaCommitted: () => void
  /** Save the selected material as a library item (App.tsx owns
   * `extract_material_item` + the write/toast flow — see its doc comment).
   * Omitted entirely on a platform with no library backend, same posture as
   * the ContextualDock's Save to Library verb; this component additionally
   * gates the button on `libraryStore().available()` itself since it has no
   * other signal of platform capability. */
  onSaveToLibrary?: (materialId: bigint) => void
  /** Rename a material in place. Returns inline error text (a kernel
   *  refusal) or null on success — mirroring TagsPanel's onRenameTag.
   *  Omitted entirely hides the rename control (defensive; App.tsx always
   *  wires this). */
  onRenameMaterial?: (id: bigint, name: string) => string | null
  /** Request a material delete. The caller decides whether to confirm
   *  first (checking `scene.material_usage`) before actually deleting. */
  onDeleteMaterial?: (id: bigint) => void
  /** A material's colour or texture was edited: what is drawn changes, so
   *  the viewport rebuilds the faces that wear it. Omitted, the edit
   *  controls are hidden. */
  onLookChanged?: () => void
  /** Make a copy of a material under a new name; answers with its id. */
  onDuplicateMaterial?: (id: bigint, name: string) => bigint | null
  /** Open the Library on its Materials row (only offered with a working
   *  library backend). */
  onOpenLibraryMaterials?: () => void
}

/** `0` = PNG, `1` = JPEG, read from the image's own first bytes. */
export function imageFormatOf(bytes: Uint8Array): 0 | 1 {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8 ? 1 : 0
}

/** `#rrggbb` for three colour bytes. */
function hexOf(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')
}

/** `[r, g, b]` from `#rrggbb`. */
function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.substring(0, 2), 16), parseInt(h.substring(2, 4), 16), parseInt(h.substring(4, 6), 16)]
}

/** A picture's height over its width; 1 where the browser cannot tell. */
async function pictureRatio(file: Blob): Promise<number> {
  try {
    const bitmap = await createImageBitmap(file)
    const ratio = bitmap.height / bitmap.width
    bitmap.close()
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
  } catch {
    return 1
  }
}

/** A stored tile side (meters) as the text its field starts from. */
function metersText(v: number): string {
  return String(Number(v.toFixed(4)))
}

const PANEL_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  fontFamily: 'var(--font-family-ui)',
  fontSize: '11px',
  color: 'var(--text-secondary, #ccc)',
}

const TILE_PX = 38
const TILE_GAP_PX = 6
/** Room for the ring of the current tile, which the scroller would cut. */
const RING_PX = 4
/** Three rows of tiles; more scroll, with the edge of the fourth in sight.
 *  So the editor below stays where it is however many materials there are. */
const GRID_STYLE: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: `repeat(auto-fill, ${TILE_PX}px)`, gridAutoRows: `${TILE_PX}px`, justifyContent: 'space-between',
  gap: `${TILE_GAP_PX}px`, maxHeight: `${3 * TILE_PX + 3 * TILE_GAP_PX + 8}px`, overflowY: 'auto', flexShrink: 0,
  padding: `${RING_PX}px`, margin: `-${RING_PX}px`,
}

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  fontSize: '11px',
  fontFamily: 'var(--font-family-ui)',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px',
  padding: '2px 4px',
  boxSizing: 'border-box',
}

const BTN_STYLE: React.CSSProperties = {
  fontSize: '11px',
  fontFamily: 'var(--font-family-ui)',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px',
  padding: '3px 8px',
  cursor: 'pointer',
  width: '100%',
}

/** The preset row: each sets exactly these three values on the selected
 *  material (alpha 0 to 255, metallic and roughness 0 to 1). */
const PRESETS = [
  { label: msg`Mirror`, alpha: 255, metallic: 1, roughness: 0 },
  { label: msg`Glass`, alpha: 64, metallic: 0, roughness: 0 },
  { label: msg`Water`, alpha: 178, metallic: 0.5, roughness: 0.05 },
  { label: msg`Polished metal`, alpha: 255, metallic: 1, roughness: 0.25 },
  { label: msg`Matte`, alpha: 255, metallic: 0, roughness: 1 },
]

/**
 * Alpha (0–255) as a display percentage, clamped so only the exact extremes
 * read as "0%"/"100%" — plain rounding would show e.g. alpha=254 as "100%",
 * misleadingly implying fully opaque.
 */
function alphaToDisplayPercent(alpha: number): number {
  if (alpha <= 0) return 0
  if (alpha >= 255) return 100
  return Math.min(99, Math.max(1, Math.round((alpha / 255) * 100)))
}

/**
 * A colour well that commits when the system picker closes (the native
 * `change` event), not on every `input` while it is open: one edit is one
 * undo step. The well follows `value` whenever the material changes.
 */
function TintInput({
  value,
  disabled,
  label,
  onCommit,
}: {
  value: string
  disabled: boolean
  label: string
  onCommit: (hex: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  useEffect(() => {
    const el = ref.current
    if (el === null) return
    const onChange = () => {
      setDraft(null)
      commitRef.current(el.value)
    }
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [])
  return (
    <input
      ref={ref}
      type="color"
      value={draft ?? value}
      disabled={disabled}
      aria-label={label}
      onInput={(e) => setDraft(e.currentTarget.value)}
      onChange={() => {}}
      style={{
        width: '100%',
        height: '24px',
        padding: 0,
        border: '1px solid var(--border-strong, #555)',
        borderRadius: '3px',
        cursor: 'pointer',
        boxSizing: 'border-box',
      }}
    />
  )
}

export function MaterialPalette({
  scene,
  docRev,
  docGeneration = 0,
  currentMaterialId,
  revealNonce,
  onSelectMaterial,
  onMaterialCreated,
  onDocumentChanged,
  onSaveToLibrary,
  onAlphaCommitted,
  onRenameMaterial,
  onDeleteMaterial,
  onLookChanged,
  onDuplicateMaterial,
  onOpenLibraryMaterials,
}: Props) {
  const { t, i18n } = useLingui()
  const busyReason = useBusyReason()
  const busy = busyReason !== undefined
  // Suppress the docRev-triggers-re-render lint — we intentionally use it to
  // re-query material_ids from the WASM scene on each document change.
  void docRev
  const thumbCacheRef = useRef<Map<string, string>>(new Map())
  const thumbGenRef = useRef(docGeneration)
  // Drop the cache SYNCHRONOUSLY on a document load, before the render below
  // reads it: a fresh document reuses the same material handles for different
  // textures, so a stale entry would otherwise paint the wrong thumbnail on
  // the very first post-load render (an effect-time clear runs too late).
  if (thumbGenRef.current !== docGeneration) {
    for (const url of thumbCacheRef.current.values()) URL.revokeObjectURL(url)
    thumbCacheRef.current.clear()
    thumbGenRef.current = docGeneration
  }
  // Revoke on unmount too, so the URLs never leak for the tab's lifetime
  // (audit q-web-robustness).
  useEffect(() => {
    const cache = thumbCacheRef.current
    return () => {
      for (const url of cache.values()) URL.revokeObjectURL(url)
      cache.clear()
    }
  }, [])

  // Listed by name (case-insensitive, numeric: "Paint 2" before "Paint 10").
  // Materials with the same name keep their creation order.
  const materialIds = Array.from(scene.material_ids())
    .map((id) => ({ id, name: scene.material_info(id)?.name() ?? '' }))
    .sort((a, b) => compareNames(a.name, b.name))
    .map((m) => m.id)

  // --- Filter state ---
  // Live, case-insensitive substring match on material name. Applied at
  // render time against the already-fresh materialIds — filtering never
  // touches the scene and never clears the current selection (the Default
  // row and the opacity slider are unaffected).
  const [filter, setFilter] = useState('')
  const normalizedFilter = filter.toLowerCase()
  const filteredMaterialIds =
    normalizedFilter === ''
      ? materialIds
      : materialIds.filter((id) => {
          const info = scene.material_info(id)
          return info !== undefined && info.name().toLowerCase().includes(normalizedFilter)
        })

  // Scroll the selected swatch into view whenever the selection changes —
  // in particular the Alt-eyedropper's sample→select loop (paint-tool design
  // §1), which can land on a swatch far down a long list with no visible
  // cue that anything happened. `block: 'nearest'` (the same convention
  // DocumentTree's primary-selection scroll and TagsPanel's reveal-tag
  // scroll both use) is a no-op when the row is already fully visible, so an
  // ordinary click on a swatch already in view doesn't yank the scroll
  // position — only an off-screen selection actually scrolls. This effect
  // fires on every mount too (there's always a "current" selection — the
  // Default swatch at minimum, unlike DocumentTree's possibly-empty
  // selection) — TagsPanel's double-optional `?.scrollIntoView?.(...)` call
  // (rather than DocumentTree's bare call) so environments without a real
  // scrollIntoView (jsdom without a polyfill) degrade to a silent no-op
  // instead of throwing.
  //
  // A live filter can hide the row the eyedropper just landed on outright —
  // nothing to scroll to, and the pick would look like it silently did
  // nothing. `pendingScrollRef` bridges the two renders this needs: the
  // dedicated effect below (keyed on `currentMaterialId` alone, so it never
  // fires from the user just typing a filter over an already-selected
  // swatch — that swatch stays hidden without disturbing the selection, see
  // the "filtering out the selected material" spec) arms the flag on every
  // selection change; this deps-less effect runs after every commit,
  // consumes the flag once its target row is actually renderable — clearing
  // the filter first, and waiting for the resulting re-render, if the
  // current filter hides it — and then scrolls.
  const selectedRowRef = useRef<HTMLButtonElement | null>(null)
  const pendingScrollRef = useRef(false)
  useEffect(() => {
    pendingScrollRef.current = true
  }, [currentMaterialId, revealNonce])
  useEffect(() => {
    if (!pendingScrollRef.current) return
    if (normalizedFilter !== '' && currentMaterialId !== MATERIAL_SENTINEL) {
      const info = scene.material_info(currentMaterialId)
      const hiddenByFilter = info === undefined || !info.name().toLowerCase().includes(normalizedFilter)
      if (hiddenByFilter) {
        setFilter('')
        return // wait for the filter-cleared re-render; flag stays armed
      }
    }
    pendingScrollRef.current = false
    selectedRowRef.current?.scrollIntoView?.({ block: 'nearest' })
  })

  // --- Name ---
  // Goes up to put the focus into the name field, all selected: after a new
  // material, a copy, or a double-click on a tile.
  const [nameFocus, setNameFocus] = useState(0)
  const nameFocused = useRef(0)
  const [nameError, setNameError] = useState<string | null>(null)
  useEffect(() => setNameError(null), [currentMaterialId])
  function commitName(name: string): boolean {
    if (onRenameMaterial === undefined) return true
    // A held name keeps its text and commits nothing (D10, D16).
    if (busy) {
      pulseBusy()
      return false
    }
    const err = onRenameMaterial(currentMaterialId, name)
    setNameError(err)
    return err === null
  }

  function clickSwatch(id: bigint) {
    // A held palette selects nothing (D16).
    if (busy) pulseBusy()
    else onSelectMaterial(id)
  }

  // --- Opacity state ---
  // Non-null only mid-drag/mid-keystroke, so the slider tracks the pointer
  // without a kernel round trip on every tick; committed (and cleared) on
  // release so a whole gesture is one undo step, not one per tick.
  const [draggingAlpha, setDraggingAlpha] = useState<number | null>(null)
  const selectedMaterialInfo =
    currentMaterialId === MATERIAL_SENTINEL ? undefined : scene.material_info(currentMaterialId)
  const selectedName = selectedMaterialInfo?.name()
  const name = selectedName ?? ''
  // A newly selected swatch starts from its own alpha, not a stale drag value
  // left over from whatever was selected before.
  useEffect(() => setDraggingAlpha(null), [currentMaterialId])

  // commitAlpha is redefined every render (closes over current state/props),
  // so a ref lets the unmount cleanup below always call the latest version —
  // otherwise an in-progress drag silently loses its value if this panel
  // unmounts (e.g. the Materials tray section collapses) before any of
  // onPointerUp/onKeyUp/onBlur has fired.
  function commitAlpha() {
    if (draggingAlpha === null || selectedMaterialInfo === undefined) return
    // A drag still under way when busy begins is dropped, not written (D16).
    if (busy) {
      setDraggingAlpha(null)
      return
    }
    scene.set_material_alpha(currentMaterialId, draggingAlpha)
    setDraggingAlpha(null)
    // onAlphaCommitted (Viewport.syncMaterialOpacity) updates the built
    // THREE materials in place and itself calls onDocumentChanged — calling
    // it here too would double-fire the doc-change bookkeeping (docRev,
    // dirty-marking) per commit.
    onAlphaCommitted()
  }
  const commitAlphaRef = useRef(commitAlpha)
  commitAlphaRef.current = commitAlpha
  useEffect(() => () => commitAlphaRef.current(), [])

  // --- Surface (metallic / roughness) state ---
  // Same shape as the opacity drag: values live here mid-gesture and commit
  // as one undo step on release.
  const [draggingSurface, setDraggingSurface] = useState<{ metallic: number; roughness: number } | null>(null)
  useEffect(() => setDraggingSurface(null), [currentMaterialId])
  function commitSurface() {
    if (draggingSurface === null || selectedMaterialInfo === undefined) return
    if (busy) {
      setDraggingSurface(null)
      return
    }
    scene.set_material_pbr(currentMaterialId, draggingSurface.metallic, draggingSurface.roughness)
    setDraggingSurface(null)
    onAlphaCommitted()
  }
  const commitSurfaceRef = useRef(commitSurface)
  commitSurfaceRef.current = commitSurface
  useEffect(() => () => commitSurfaceRef.current(), [])

  // A preset replaces all three values, so a slider drag still pending is
  // dropped rather than committed (the buttons keep focus on the slider, so
  // no blur commits it first).
  function applyPreset({ alpha, metallic, roughness }: (typeof PRESETS)[number]) {
    if (selectedMaterialInfo === undefined || busy) return
    setDraggingAlpha(null)
    setDraggingSurface(null)
    scene.set_material_look(currentMaterialId, alpha, metallic, roughness)
    onAlphaCommitted()
  }

  // Focus target after the filter is cleared via the × button — that button
  // unmounts the instant the filter becomes empty, which would otherwise
  // drop focus to <body>.
  const filterInputRef = useRef<HTMLInputElement>(null)
  const pictureInputRef = useRef<HTMLInputElement>(null)
  const [addError, setAddError] = useState<string | null>(null)

  /** A new material: current, and its name ready to be typed. */
  function added(id: bigint) {
    setAddError(null)
    setFilter('')
    onMaterialCreated(id)
    onDocumentChanged()
    setNameFocus((n) => n + 1)
  }

  const names = new Set(materialIds.map((id) => scene.material_info(id)?.name() ?? ''))

  function addColor() {
    if (busy) {
      pulseBusy()
      return
    }
    const name = copyName('', names, (_, n) => t`Color ${n}`)
    added(scene.add_material(name, 0xb8, 0xb8, 0xb8, 255))
  }

  async function addPicture(file: File) {
    if (busy) {
      pulseBusy()
      return
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const base = file.name.replace(/\.[^.]+$/, '') || file.name
    const name = copyName(base, names, (b, n) => (n === 1 ? b : `${b} ${n}`))
    const ratio = await pictureRatio(file)
    try {
      added(scene.add_texture_material(name, 255, 255, 255, 255, bytes, imageFormatOf(bytes), 1, ratio))
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const code = parseKernelErrorCode(err)
      setAddError(code !== null ? kernelErrorMessage(code, raw) : raw)
    }
  }

  function duplicate() {
    if (onDuplicateMaterial === undefined || selectedName === undefined) return
    if (busy) {
      pulseBusy()
      return
    }
    const name = copyName(selectedName, names, (of, n) => (n === 1 ? t`${of} copy` : t`${of} copy ${n}`))
    const id = onDuplicateMaterial(currentMaterialId, name)
    if (id !== null) added(id)
  }

  // --- Edit material state ---
  const [editError, setEditError] = useState<string | null>(null)
  // Whether the tint picker shows for a textured material: on when it is
  // tinted already, or once the user turns Colorize on.
  const [colorizeOn, setColorizeOn] = useState<boolean | null>(null)
  // Tile fields: null shows the stored size; text while being typed.
  const [tileW, setTileW] = useState<string | null>(null)
  const [tileH, setTileH] = useState<string | null>(null)
  const [keepRatio, setKeepRatio] = useState(true)
  const replaceInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setEditError(null)
    setColorizeOn(null)
    setTileW(null)
    setTileH(null)
  }, [currentMaterialId])

  const editable = selectedMaterialInfo !== undefined && onLookChanged !== undefined
  const selTextured = selectedMaterialInfo?.has_texture() ?? false
  const selHex = selectedMaterialInfo !== undefined
    ? hexOf(selectedMaterialInfo.r(), selectedMaterialInfo.g(), selectedMaterialInfo.b())
    : '#ffffff'
  const selTinted = selHex !== '#ffffff'
  const showTint = !selTextured || (colorizeOn ?? selTinted)
  // A color has no tile: its first picture starts 1 m wide.
  const storedW = editable && selTextured ? selectedMaterialInfo.world_w() : 1
  const storedH = editable && selTextured ? selectedMaterialInfo.world_h() : 1
  const tileWText = tileW ?? metersText(storedW)
  const tileHText = tileH ?? metersText(storedH)
  const tileSize = readTextureSize(tileWText, tileHText)
  const tileWBad = readTextureSize(tileWText, '1').kind !== 'ok'
  const tileHBad = readTextureSize('1', tileHText).kind !== 'ok'

  /** Run one look edit: busy-gated, a kernel refusal shown under the pane. */
  function editLook(run: () => void): boolean {
    if (busy) {
      pulseBusy()
      return false
    }
    try {
      run()
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const code = parseKernelErrorCode(err)
      setEditError(code !== null ? kernelErrorMessage(code, raw) : raw)
      return false
    }
    setEditError(null)
    onLookChanged?.()
    return true
  }

  function commitTint(hex: string) {
    if (!editable || hex.toLowerCase() === selHex) return
    const [r, g, b] = rgbOf(hex)
    editLook(() => scene.set_material_color(currentMaterialId, r, g, b))
  }

  function setColorize(on: boolean) {
    setColorizeOn(on)
    // Turning it off shows the image as it is again: a white tint.
    if (!on && selTinted) editLook(() => scene.set_material_color(currentMaterialId, 255, 255, 255))
  }

  function editTile(which: 'w' | 'h', text: string) {
    const ratio = storedW > 0 && storedH > 0 ? storedH / storedW : 1
    if (which === 'w') {
      setTileW(text)
      if (keepRatio && selTextured) {
        const w = readTextureSize(text, '1')
        if (w.kind === 'ok') setTileH(metersText(w.width * ratio))
      }
    } else {
      setTileH(text)
      if (keepRatio && selTextured) {
        const h = readTextureSize('1', text)
        if (h.kind === 'ok') setTileW(metersText(h.height / ratio))
      }
    }
  }

  function commitTile() {
    if (!editable || !selTextured || tileSize.kind !== 'ok') return
    if (tileSize.width === storedW && tileSize.height === storedH) {
      setTileW(null)
      setTileH(null)
      return
    }
    const bytes = scene.material_texture_bytes(currentMaterialId)
    if (bytes === undefined) return
    const image = new Uint8Array(bytes)
    if (editLook(() => scene.set_material_texture(currentMaterialId, image, imageFormatOf(image), tileSize.width, tileSize.height))) {
      setTileW(null)
      setTileH(null)
    }
  }

  async function replaceImage(file: File) {
    if (!editable) return
    const image = new Uint8Array(await file.arrayBuffer())
    // A color that gains its first picture shows it 1 m wide, undistorted; a
    // material with a picture keeps its tile.
    const size = selTextured ? { width: storedW, height: storedH } : { width: 1, height: await pictureRatio(file) }
    editLook(() => scene.set_material_texture(currentMaterialId, image, imageFormatOf(image), size.width, size.height))
    if (replaceInputRef.current) replaceInputRef.current.value = ''
  }

  // Texture thumbnail cache: object URLs keyed by material handle, held in a
  // mount-scoped ref (not module-global) so it can't outlive the palette and
  // leak, and is dropped wholesale on a document load — see the effect below.
  const thumbCache = thumbCacheRef.current

  const choices: AddChoice[] = [
    { label: t`New color`, run: addColor },
    { label: t`New from a picture…`, run: () => pictureInputRef.current?.click() },
    ...(onOpenLibraryMaterials !== undefined && libraryStore().available() ? [{ label: t`From Library…`, run: onOpenLibraryMaterials }] : []),
  ]
  const tile = (selected: boolean, background: string): React.CSSProperties => ({
    width: '100%', height: '100%', padding: 0, borderRadius: 'var(--radius-swatch)', cursor: 'pointer', background,
    border: '1px solid var(--border-strong)', outline: selected ? '2px solid var(--accent-base)' : 'none', outlineOffset: '1px',
  })

  return (
    <div style={PANEL_STYLE}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              insetInlineStart: '6px',
              color: 'var(--text-faint, #888)',
              fontSize: '11px',
              pointerEvents: 'none',
            }}
          >
            ⌕
          </span>
          <input
            ref={filterInputRef}
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t`Filter materials…`}
            aria-label={t`Filter materials`}
            style={{
              flex: 1,
              fontSize: '11px',
              fontFamily: 'var(--font-family-ui)',
              background: 'var(--surface-input, #444)',
              color: 'var(--text-primary, #eee)',
              border: 'none',
              borderRadius: '3px',
              padding: '3px 20px',
              boxSizing: 'border-box',
            }}
          />
          {filter !== '' && (
            <button
              type="button"
              onClick={() => {
                setFilter('')
                // This button unmounts the instant the filter becomes empty
                // (it only renders while filter !== ''); without this, focus
                // would drop to <body> rather than staying in the filter flow.
                filterInputRef.current?.focus()
              }}
              aria-label={t`Clear filter`}
              {...tipProps(t`Clear filter`)}
              style={{
                position: 'absolute',
                insetInlineEnd: '4px',
                background: 'none',
                border: 'none',
                color: 'var(--text-faint, #888)',
                cursor: 'pointer',
                fontSize: '13px',
                lineHeight: 1,
                padding: '2px',
              }}
            >
              ×
            </button>
          )}
        </div>
        <AddButton label={t`New material`} busyReason={busyReason} choices={choices} />
        <input
          ref={pictureInputRef}
          type="file"
          accept="image/png,image/jpeg"
          aria-label={t`Picture for a new material`}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file !== undefined) void addPicture(file)
          }}
          style={{ display: 'none' }}
        />
      </div>
      {addError !== null && <div role="alert" style={{ fontSize: '10px', color: 'var(--scene-delete-text)' }}>{addError}</div>}

      <div role="group" aria-label={t`Materials in this model`} style={GRID_STYLE}>
        <button
          ref={currentMaterialId === MATERIAL_SENTINEL ? selectedRowRef : undefined}
          type="button"
          aria-label={t`Default (unpainted)`}
          aria-pressed={currentMaterialId === MATERIAL_SENTINEL}
          aria-disabled={busy ? 'true' : undefined}
          {...tipProps(t`Default (unpainted)`, busyReason)}
          onClick={() => clickSwatch(MATERIAL_SENTINEL)}
          style={tile(currentMaterialId === MATERIAL_SENTINEL, 'linear-gradient(135deg, #cccccc 46%, #8f8f8f 47%, #8f8f8f 53%, #cccccc 54%)')}
        />
        {filteredMaterialIds.map((id) => {
          const info = scene.material_info(id)
          if (info === undefined) return null
          const hex = hexOf(info.r(), info.g(), info.b())
          const selected = id === currentMaterialId

          // Texture thumbnail
          let thumbUrl: string | undefined = undefined
          if (info.has_texture()) {
            // Keyed by the look's revision too: an edited image gets a new
            // thumbnail, and the old one's URL is let go.
            const cacheKey = `${id}@${info.look_rev?.() ?? 0}`
            if (!thumbCache.has(cacheKey)) {
              for (const [key, url] of thumbCache) {
                if (key.startsWith(`${id}@`)) {
                  URL.revokeObjectURL(url)
                  thumbCache.delete(key)
                }
              }
              const bytes = scene.material_texture_bytes(id)
              if (bytes !== undefined) {
                const image = new Uint8Array(bytes)
                const mime = imageFormatOf(image) === 1 ? 'image/jpeg' : 'image/png'
                thumbCache.set(cacheKey, URL.createObjectURL(new Blob([image], { type: mime })))
              }
            }
            thumbUrl = thumbCache.get(cacheKey)
          }
          const name = info.name()
          const sheen = swatchSheen(info.metallic(), info.roughness())
          return (
            <button
              key={id.toString()}
              ref={selected ? selectedRowRef : undefined}
              type="button"
              data-material-tile
              aria-label={name}
              aria-pressed={selected}
              aria-disabled={busy ? 'true' : undefined}
              {...tipProps(name, busyReason)}
              onClick={() => clickSwatch(id)}
              onDoubleClick={() => { if (!busy) setNameFocus((n) => n + 1) }}
              style={tile(selected, `${sheen === null ? '' : `${sheen}, `}${thumbUrl !== undefined ? `url(${thumbUrl}) center/cover` : hex}`)}
            />
          )
        })}
      </div>
      {normalizedFilter !== '' && filteredMaterialIds.length === 0 && (
        <div style={{ color: 'var(--text-faint, #888)', fontSize: '10px', padding: '4px 0' }}>
          <Trans>No materials match</Trans>
        </div>
      )}

      {selectedMaterialInfo === undefined || selectedName === undefined ? (
        <EditSection name={<span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}><Trans>Default has nothing to set. Choose a material to edit it.</Trans></span>} />
      ) : (
        <EditSection
          name={
            <NameField
              key={currentMaterialId.toString()}
              label={t`Name of the material`}
              value={selectedName}
              readOnly={busy || onRenameMaterial === undefined}
              error={nameError}
              onCommit={commitName}
              focusKey={nameFocus}
              focusedKey={nameFocused}
            />
          }
          actions={
            <>
              {onDuplicateMaterial !== undefined && (
                <IconButton icon={copySvg} label={t`Duplicate material`} tip={t`Make a copy of this material`} busyReason={busyReason} onClick={duplicate} />
              )}
              {onSaveToLibrary !== undefined && libraryStore().available() && (
                <IconButton icon={saveSvg} label={t`Save to Library`} tip={t`Keep this material for other models`} busyReason={busyReason} onClick={() => onSaveToLibrary(currentMaterialId)} />
              )}
              {onDeleteMaterial !== undefined && (
                <IconButton icon={deleteSvg} label={t`Delete material ${name}`} tip={t`Delete this material`} busyReason={busyReason} onClick={() => onDeleteMaterial(currentMaterialId)} />
              )}
            </>
          }
        >
          {editable && (
            <div data-material-edit-pane style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {selTextured && (
                <label style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '10px' }}>
                  <input
                    type="checkbox"
                    checked={showTint}
                    disabled={busy}
                    onChange={(e) => setColorize(e.target.checked)}
                  />
                  <Trans>Colorize</Trans>
                </label>
              )}
              {showTint && (
                <TintInput
                  value={selHex}
                  disabled={busy}
                  label={selTextured ? t`Tint for ${selectedName}` : t`Color for ${selectedName}`}
                  onCommit={commitTint}
                />
              )}
              {selTextured && (
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-faint, #888)', flexShrink: 0 }}>{t({ comment: 'Abbreviation for width, label beside the texture width field', message: 'W:' })}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={t`Tile width`}
                  aria-invalid={tileWBad ? 'true' : undefined}
                  value={tileWText}
                  readOnly={busy}
                  onChange={(e) => editTile('w', e.target.value)}
                  onKeyDown={(e) => { if (isComposingKey(e)) return; if (e.key === 'Enter') commitTile() }}
                  onBlur={commitTile}
                  style={{ ...INPUT_STYLE, width: '60px', ...(tileWBad ? { borderColor: 'var(--status-leaky, #d33)', color: 'var(--status-leaky, #d33)' } : {}) }}
                />
                <span style={{ color: 'var(--text-faint, #888)', flexShrink: 0 }}>{t({ comment: 'Abbreviation for height, label beside the texture height field', message: 'H:' })}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={t`Tile height`}
                  aria-invalid={tileHBad ? 'true' : undefined}
                  value={tileHText}
                  readOnly={busy}
                  onChange={(e) => editTile('h', e.target.value)}
                  onKeyDown={(e) => { if (isComposingKey(e)) return; if (e.key === 'Enter') commitTile() }}
                  onBlur={commitTile}
                  style={{ ...INPUT_STYLE, width: '60px', ...(tileHBad ? { borderColor: 'var(--status-leaky, #d33)', color: 'var(--status-leaky, #d33)' } : {}) }}
                />
                <button
                    type="button"
                    aria-pressed={keepRatio}
                    aria-label={t`Keep the tile's proportions`}
                    {...tipProps(t`Keep the tile's proportions`)}
                    onClick={() => setKeepRatio((v) => !v)}
                    style={{ ...BTN_STYLE, width: 'auto', padding: '1px 4px', opacity: keepRatio ? 1 : 0.5 }}
                  >
                    ⛓
                </button>
              </div>
              )}
              {selTextured && (tileWBad || tileHBad) && (
                <span style={{ color: 'var(--status-leaky)', fontSize: '10px' }}>
                  <Trans>A tile side must be a length above zero.</Trans>
                </span>
              )}
              <input
                ref={replaceInputRef}
                type="file"
                accept="image/png,image/jpeg"
                aria-label={selTextured ? t`Replace image` : t`Add image`}
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file !== undefined) void replaceImage(file)
                }}
                style={{ display: 'none' }}
              />
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  type="button"
                  style={BTN_STYLE}
                  disabled={busy}
                  {...tipProps(selTextured ? t`Put another picture in its place` : t`Show a picture on this material`, busyReason)}
                  onClick={() => replaceInputRef.current?.click()}
                >
                  {selTextured ? <Trans>Replace image…</Trans> : <Trans>Add image…</Trans>}
                </button>
                {selTextured && (
                  <button
                    type="button"
                    style={BTN_STYLE}
                    disabled={busy}
                    {...tipProps(t`Go back to a plain color`, busyReason)}
                    onClick={() => editLook(() => scene.clear_material_texture(currentMaterialId))}
                  >
                    <Trans>Remove image</Trans>
                  </button>
                )}
              </div>
              {editError !== null && (
                <span style={{ color: 'var(--status-leaky)', fontSize: '10px' }}>{editError}</span>
              )}
            </div>
          )}

          <div role="group" aria-label={t`Presets`} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {PRESETS.map((preset) => (
              <button
                key={preset.label.id}
                type="button"
                disabled={busy}
                {...tipProps(t`Set opacity, metallic and reflection to this look`, busyReason)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyPreset(preset)}
                style={{
                  ...BTN_STYLE,
                  width: 'auto',
                  flex: '1 0 auto',
                }}
              >
                {i18n._(preset.label)}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span style={{ width: '58px', color: 'var(--text-tertiary, #aaa)', fontSize: '10px' }}>{t`Opacity`}</span>
            <input
              type="range"
              min="0"
              max="255"
              step="1"
              disabled={busy}
              value={draggingAlpha ?? selectedMaterialInfo?.a() ?? 255}
              onChange={(e) => setDraggingAlpha(Number(e.target.value))}
              onPointerUp={commitAlpha}
              onKeyUp={commitAlpha}
              onBlur={commitAlpha}
              aria-label={t`Opacity for ${selectedName}`}
              title={busyReason}
              style={{ flex: 1, minWidth: 0 }}
            />
            <span style={{ width: '32px', textAlign: 'end', color: 'var(--text-tertiary, #aaa)' }}>
              {alphaToDisplayPercent(draggingAlpha ?? selectedMaterialInfo?.a() ?? 255)}%
            </span>
          </div>

          {/* Surface: metallic, and the roughness turned round as Reflection:
              more of it mirrors more. */}
          {(['metallic', 'roughness'] as const).map((which) => {
            const stored =
              selectedMaterialInfo === undefined
                ? which === 'metallic' ? 0 : 1
                : which === 'metallic' ? selectedMaterialInfo.metallic() : selectedMaterialInfo.roughness()
            const factor = draggingSurface?.[which] ?? stored
            const percent = Math.round((which === 'metallic' ? factor : 1 - factor) * 100)
            const label = which === 'metallic' ? t`Metallic` : t`Reflection`
            return (
              <div key={which} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <span style={{ width: '58px', color: 'var(--text-tertiary, #aaa)', fontSize: '10px' }}>{label}</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  disabled={busy}
                  title={busyReason}
                  value={percent}
                  onChange={(e) => {
                    const shown = Number(e.target.value)
                    const v = (which === 'metallic' ? shown : 100 - shown) / 100
                    const cur = draggingSurface ?? {
                      metallic: selectedMaterialInfo?.metallic() ?? 0,
                      roughness: selectedMaterialInfo?.roughness() ?? 1,
                    }
                    setDraggingSurface({ ...cur, [which]: v })
                  }}
                  onPointerUp={commitSurface}
                  onKeyUp={commitSurface}
                  onBlur={commitSurface}
                  aria-label={which === 'metallic' ? t`Metallic for ${selectedName}` : t`Reflection for ${selectedName}`}
                  style={{ flex: 1, minWidth: 0 }}
                />
                <span style={{ width: '32px', textAlign: 'end', color: 'var(--text-tertiary, #aaa)' }}>
                  {percent}%
                </span>
              </div>
            )
          })}
        </EditSection>
      )}
    </div>
  )
}
