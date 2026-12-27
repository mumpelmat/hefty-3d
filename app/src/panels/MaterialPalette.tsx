/**
 * MaterialPalette — document-level material swatch panel.
 *
 * Shows all materials in the document palette as swatches. The selected swatch
 * is the "current material" fed to the Paint tool. Controls:
 *   - "Add color" — opens a color picker + name input → add_material()
 *   - "Add texture" — file input + world-size input → add_texture_material()
 *   - Textured swatches show a small thumbnail of the uploaded image.
 *   - Opacity slider — adjusts the selected swatch's alpha (color or
 *     texture alike) → set_material_alpha(). Live while dragging, but only
 *     commits to the kernel (one undo step) on release.
 *   - Metallic and Reflection sliders — the selected swatch's physically based
 *     surface factors → set_material_pbr() (Reflection is 1 - roughness). Same drag-then-commit shape as
 *     opacity; the viewport applies them in place through `onAlphaCommitted`.
 *   - Preset row (Mirror, Glass, Water, Polished metal, Matte) — one click
 *     sets opacity, metallic and roughness → set_material_look(), one undo
 *     step, then `onAlphaCommitted` like the sliders.
 *   - Per-swatch Rename (✎ button, or double-click the name — Finder-style,
 *     like TagsPanel) and Delete (× button; the caller decides whether to
 *     confirm, based on `material_usage`).
 *   - Per-swatch Edit (⚙ button) and the "Edit material" sub-pane for the
 *     selected swatch: its colour (for a textured one, the "Colorize" tint;
 *     white shows the image as it is), its image (add, replace, remove) and
 *     the real-world size of one tile → set_material_color(),
 *     set_material_texture(), clear_material_texture(). Each is one undo
 *     step; a tile size that is not a length above zero turns its field
 *     red and is never sent.
 *   - "From Library…" — opens the Library on its Materials row, where a
 *     saved material is added to this palette (`onOpenLibraryMaterials`).
 *
 * Props:
 *   `scene`        — the WASM scene (for material queries / mutations)
 *   `docRev`       — bumped by the parent on any document change
 *   `currentMaterialId` — currently selected material handle
 *   `onSelectMaterial`  — called when the user picks a different swatch
 *   `onDocumentChanged` — called after a material is added or changed
 *   `onAlphaCommitted` — called after an opacity commit so the viewport can
 *     apply the new alpha to its already-built materials in place (alpha is
 *     live render state, resolved from the palette at render time rather
 *     than baked into geometry — no re-tessellation needed or wanted)
 *   `onRenameMaterial` — commit a rename; returns inline error text (a
 *     kernel refusal) or null on success, mirroring TagsPanel's onRenameTag.
 *   `onDeleteMaterial` — request a delete; the caller (App.tsx) decides
 *     whether to confirm first (checking `scene.material_usage`).
 */

import { useIsRtl } from '../i18n/direction'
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
  /** Make a material current WITHOUT picking up the Paint tool (the ⚙
   *  button opens its edit pane). Falls back to `onSelectMaterial`. */
  onFocusMaterial?: (id: bigint) => void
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

/** A stored tile side (meters) as the text its field starts from. */
function metersText(v: number): string {
  return String(Number(v.toFixed(4)))
}

/** Two clicks on one swatch this close together rename it (see `clickSwatch`). */
const RENAME_DOUBLE_CLICK_MS = 500

const PANEL_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  fontFamily: 'monospace',
  fontSize: '11px',
  color: 'var(--text-secondary, #ccc)',
}

const SWATCH_STYLE: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: '3px',
  cursor: 'pointer',
  border: '2px solid transparent',
  flexShrink: 0,
  position: 'relative',
  overflow: 'hidden',
}

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  fontSize: '11px',
  fontFamily: 'monospace',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px',
  padding: '2px 4px',
  boxSizing: 'border-box',
}

const BTN_STYLE: React.CSSProperties = {
  fontSize: '11px',
  fontFamily: 'monospace',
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
 * Toggle header for an in-panel collapsible sub-pane ("Add color" / "Add
 * texture") — the whole row is one <button>, chevron + label, matching the
 * TraySection/TagsPanel collapse idiom used elsewhere in the tray.
 */
function SubPaneHeader({
  label,
  expanded,
  onToggle,
}: {
  label: string
  expanded: boolean
  onToggle: () => void
}) {
  const rtl = useIsRtl()
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%',
        background: 'none',
        border: 'none',
        padding: 0,
        cursor: 'pointer',
        textAlign: 'start',
        fontWeight: 'bold',
        fontFamily: 'monospace',
        color: 'var(--text-tertiary, #aaa)',
        fontSize: '10px',
      }}
    >
      <span>{label}</span>
      <span aria-hidden="true">{expanded ? '▾' : rtl ? '◂' : '▸'}</span>
    </button>
  )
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
  onFocusMaterial,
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
  const selectedRowRef = useRef<HTMLDivElement | null>(null)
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

  // --- Rename state (Finder-style, mirroring TagsPanel) ---
  const [editingMaterialId, setEditingMaterialId] = useState<bigint | null>(null)
  const [editingText, setEditingText] = useState('')
  const [editingError, setEditingError] = useState<string | null>(null)

  // A double-click on a swatch renames it — detected by hand from the two
  // clicks rather than the browser's `dblclick`: selecting a material on the
  // first click moves the opacity slider under the newly selected row, so
  // the rows above shift and the second click lands on the row container
  // instead of the name, and the browser never fires `dblclick` (its two
  // clicks hit different nodes). Two clicks on the same material within
  // `RENAME_DOUBLE_CLICK_MS` open the editor, wherever in the row they land.
  const lastSwatchClickRef = useRef<{ id: bigint; at: number } | null>(null)
  function clickSwatch(id: bigint, name: string) {
    // A held palette selects nothing and opens no editor (D16).
    if (busy) {
      pulseBusy()
      return
    }
    if (editingMaterialId === id) return // clicks inside the open editor are its own
    const now = Date.now()
    const last = lastSwatchClickRef.current
    lastSwatchClickRef.current = { id, at: now }
    if (last !== null && last.id === id && now - last.at <= RENAME_DOUBLE_CLICK_MS) {
      lastSwatchClickRef.current = null
      startRename(id, name)
      return
    }
    onSelectMaterial(id)
  }
  function startRename(id: bigint, currentName: string) {
    if (onRenameMaterial === undefined) return
    if (busy) {
      pulseBusy()
      return
    }
    setEditingMaterialId(id)
    setEditingText(currentName)
    setEditingError(null)
  }
  function cancelRename() {
    setEditingMaterialId(null)
    setEditingText('')
    setEditingError(null)
  }
  function commitRename(id: bigint, currentName: string) {
    if (onRenameMaterial === undefined) return
    // A held name keeps its text and commits nothing (D10, D16).
    if (busy) {
      pulseBusy()
      return
    }
    const next = editingText.trim()
    if (next.length === 0 || next === currentName) {
      cancelRename()
      return
    }
    const err = onRenameMaterial(id, next)
    if (err !== null) {
      setEditingError(err)
      return
    }
    cancelRename()
  }

  // --- Opacity state ---
  // Non-null only mid-drag/mid-keystroke, so the slider tracks the pointer
  // without a kernel round trip on every tick; committed (and cleared) on
  // release so a whole gesture is one undo step, not one per tick.
  const [draggingAlpha, setDraggingAlpha] = useState<number | null>(null)
  const selectedMaterialInfo =
    currentMaterialId === MATERIAL_SENTINEL ? undefined : scene.material_info(currentMaterialId)
  const selectedName = selectedMaterialInfo?.name()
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

  // --- Add sub-pane collapse state ---
  // Independent per sub-pane, session-only (no persistence) — both start
  // collapsed so the pane opens compact and the user opts into either flow.
  const [colorOpen, setColorOpen] = useState(false)
  const [textureOpen, setTextureOpen] = useState(false)

  // --- Add color state ---
  // null until the user actually picks a color. The native <input
  // type="color"> still needs a seed value to render (`#4488cc`), but that
  // seed is never treated as "chosen" — the prompt-state overlay below covers
  // it until the first change event.
  const [newColorHex, setNewColorHex] = useState<string | null>(null)
  const [newColorName, setNewColorName] = useState('')
  // Focus target after a successful add — the natural next action is adding
  // another color, so focus returns to the Name field rather than dropping
  // to <body> when the just-clicked "+ Add color" button disables itself.
  const newColorNameInputRef = useRef<HTMLInputElement>(null)
  // Focus target after the filter is cleared via the × button — that button
  // unmounts the instant the filter becomes empty, which would otherwise
  // drop focus to <body>.
  const filterInputRef = useRef<HTMLInputElement>(null)

  // --- Add texture state ---
  const [texName, setTexName] = useState('')
  const [texWorldW, setTexWorldW] = useState('1.0')
  const [texWorldH, setTexWorldH] = useState('1.0')
  const [texError, setTexError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)

  function handleAddColor() {
    if (busy) {
      pulseBusy()
      return
    }
    if (newColorHex === null) return // disabled in the UI until a color is chosen
    const name = newColorName.trim() || `Color ${materialIds.length + 1}`
    const hex = newColorHex.replace('#', '')
    const r = parseInt(hex.substring(0, 2), 16)
    const g = parseInt(hex.substring(2, 4), 16)
    const b = parseInt(hex.substring(4, 6), 16)
    const id = scene.add_material(name, r, g, b, 255)
    onMaterialCreated(id)
    onDocumentChanged()
    setNewColorName('')
    setNewColorHex(null)
    // The Name input is still mounted (the sub-pane stays expanded), so this
    // is a plain synchronous focus move — no timeout needed.
    newColorNameInputRef.current?.focus()
  }

  async function handleAddTexture() {
    if (busy) {
      pulseBusy()
      return
    }
    setTexError(null)
    const file = pendingFile
    if (file === null) {
      setTexError(t`Choose an image file first.`)
      return
    }
    const name = texName.trim() || file.name
    // A bare number is meters; a unit ("600mm", "2'") is read as written.
    const size = readTextureSize(texWorldW, texWorldH)
    if (size.kind !== 'ok') {
      setTexError(size.kind === 'unreadable' ? unreadableEntry(size.value) : t`World size must be positive numbers.`)
      return
    }
    const { width: ww, height: wh } = size
    const format = file.type === 'image/jpeg' ? 1 : 0
    const bytes = new Uint8Array(await file.arrayBuffer())
    try {
      const id = scene.add_texture_material(name, 255, 255, 255, 255, bytes, format, ww, wh)
      onMaterialCreated(id)
      onDocumentChanged()
      setTexName('')
      setPendingFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (err) {
      setTexError(err instanceof Error ? err.message : String(err))
    }
  }

  // --- Edit material state ---
  const [editOpen, setEditOpen] = useState(false)
  const editHeaderRef = useRef<HTMLDivElement | null>(null)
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
  // A colour material's tile fields start at 1 m (its first image's size).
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
    // A colour material that gains its first picture takes the tile size in
    // the fields (1 m unless typed); a textured one keeps its own.
    const size = selTextured ? { width: storedW, height: storedH } : tileSize.kind === 'ok' ? tileSize : { width: 1, height: 1 }
    editLook(() => scene.set_material_texture(currentMaterialId, image, imageFormatOf(image), size.width, size.height))
    if (replaceInputRef.current) replaceInputRef.current.value = ''
  }

  function openEditor(id: bigint) {
    if (busy) {
      pulseBusy()
      return
    }
    if (id !== currentMaterialId) (onFocusMaterial ?? onSelectMaterial)(id)
    setEditOpen(true)
    // After the pane renders under the new selection.
    requestAnimationFrame(() => editHeaderRef.current?.scrollIntoView?.({ block: 'nearest' }))
  }

  // Texture thumbnail cache: object URLs keyed by material handle, held in a
  // mount-scoped ref (not module-global) so it can't outlive the palette and
  // leak, and is dropped wholesale on a document load — see the effect below.
  const thumbCache = thumbCacheRef.current

  return (
    <div style={PANEL_STYLE}>
      {/* Filter */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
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
            fontFamily: 'monospace',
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

      {/* Default swatch */}
      <div
        ref={currentMaterialId === MATERIAL_SENTINEL ? selectedRowRef : undefined}
        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
      >
        <div
          onClick={() => {
            if (busy) pulseBusy()
            else onSelectMaterial(MATERIAL_SENTINEL)
          }}
          aria-disabled={busy ? 'true' : undefined}
          title={busyReason ?? t`Default (unpainted)`}
          style={{
            ...SWATCH_STYLE,
            background: '#cccccc',
            borderColor: currentMaterialId === MATERIAL_SENTINEL ? 'var(--accent-base)' : 'transparent',
          }}
        />
        <span style={{ color: 'var(--text-tertiary, #aaa)', fontSize: '10px' }}><Trans>Default</Trans></span>
      </div>

      {/* Material swatches */}
      {filteredMaterialIds.map((id) => {
        const info = scene.material_info(id)
        if (info === undefined) return null
        const hex =
          '#' +
          [info.r(), info.g(), info.b()]
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('')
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

        const isEditing = editingMaterialId === id
        const name = info.name()
        const sheen = swatchSheen(info.metallic(), info.roughness())

        return (
          <div
            key={id.toString()}
            onClick={() => clickSwatch(id, name)}
            aria-disabled={busy ? 'true' : undefined}
            title={busyReason}
          >
            <div
              ref={selected ? selectedRowRef : undefined}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <div
                title={name}
                style={{
                  ...SWATCH_STYLE,
                  background: `${sheen === null ? '' : `${sheen}, `}${thumbUrl !== undefined ? `url(${thumbUrl}) center/cover` : hex}`,
                  borderColor: selected ? 'var(--accent-base)' : 'var(--border-strong, #444)',
                }}
              />
              {isEditing ? (
                <input
                  autoFocus
                  aria-label={t`Rename material ${name}`}
                  value={editingText}
                  readOnly={busy}
                  onChange={(e) => setEditingText(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    if (isComposingKey(e)) return
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitRename(id, name)
                    } else if (e.key === 'Escape') {
                      e.stopPropagation()
                      cancelRename()
                    }
                  }}
                  onBlur={() => commitRename(id, name)}
                  spellCheck={false}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'var(--surface-input, #111)',
                    border: '1px solid var(--accent-border)',
                    borderRadius: '3px',
                    color: 'var(--text-primary, #eee)',
                    fontFamily: 'monospace',
                    fontSize: '11px',
                    padding: '1px 4px',
                    outline: 'none',
                  }}
                />
              ) : (
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    flex: 1,
                    color: selected ? 'var(--accent-base)' : 'var(--text-secondary, #ccc)',
                    cursor: 'pointer',
                  }}
                  onDoubleClick={() => startRename(id, name)}
                >
                  {name}
                </span>
              )}
              {!isEditing && onLookChanged !== undefined && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    openEditor(id)
                  }}
                  disabled={busy}
                  title={busyReason ?? t`Edit material ${name}`}
                  aria-label={t`Edit material ${name}`}
                  data-material-edit
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-faint, #666)',
                    cursor: 'pointer',
                    padding: '0 2px',
                    fontSize: '11px',
                    lineHeight: 1,
                    flexShrink: 0,
                  }}
                >
                  ⚙
                </button>
              )}
              {!isEditing && onRenameMaterial !== undefined && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    startRename(id, name)
                  }}
                  disabled={busy}
                  title={busyReason}
                  aria-label={t`Rename material ${name}`}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-faint, #666)',
                    cursor: 'pointer',
                    padding: '0 2px',
                    fontSize: '11px',
                    lineHeight: 1,
                    flexShrink: 0,
                  }}
                >
                  ✎
                </button>
              )}
              {!isEditing && onDeleteMaterial !== undefined && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDeleteMaterial(id)
                  }}
                  disabled={busy}
                  title={busyReason}
                  aria-label={t`Delete material ${name}`}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-faint, #666)',
                    cursor: 'pointer',
                    padding: '0 2px',
                    fontSize: '12px',
                    lineHeight: 1,
                    flexShrink: 0,
                  }}
                >
                  ×
                </button>
              )}
            </div>
            {isEditing && editingError !== null && (
              <div style={{ paddingBlock: '2px 4px', paddingInlineStart: '42px', fontSize: '10px', color: 'var(--scene-delete-text)' }}>
                {editingError}
              </div>
            )}
          </div>
        )
      })}
      {normalizedFilter !== '' && filteredMaterialIds.length === 0 && (
        <div style={{ color: 'var(--text-faint, #888)', fontSize: '10px', padding: '4px 0' }}>
          <Trans>No materials match</Trans>
        </div>
      )}

      {/* Presets */}
      <div style={{ borderTop: '1px solid var(--border-hairline, #444)', margin: '2px 0' }} />
      <div role="group" aria-label={t`Presets`} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {PRESETS.map((preset) => (
          <button
            key={preset.label.id}
            type="button"
            disabled={selectedMaterialInfo === undefined || busy}
            title={busyReason}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyPreset(preset)}
            style={{
              ...BTN_STYLE,
              width: 'auto',
              flex: '1 0 auto',
              opacity: selectedMaterialInfo === undefined ? 0.4 : 1,
              cursor: selectedMaterialInfo === undefined ? 'not-allowed' : 'pointer',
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
          disabled={selectedMaterialInfo === undefined || busy}
          value={draggingAlpha ?? selectedMaterialInfo?.a() ?? 255}
          onChange={(e) => setDraggingAlpha(Number(e.target.value))}
          onPointerUp={commitAlpha}
          onKeyUp={commitAlpha}
          onBlur={commitAlpha}
          aria-label={
            selectedMaterialInfo !== undefined
              ? t`Opacity for ${selectedName}`
              : t`Opacity (select a material swatch first)`
          }
          title={
            busyReason ??
            (selectedMaterialInfo === undefined ? t`Select a material swatch to adjust its opacity` : undefined)
          }
          style={{
            flex: 1,
            opacity: selectedMaterialInfo === undefined ? 0.4 : 1,
            cursor: selectedMaterialInfo === undefined ? 'not-allowed' : 'pointer',
          }}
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
              disabled={selectedMaterialInfo === undefined || busy}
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
              aria-label={
                selectedMaterialInfo !== undefined
                  ? which === 'metallic'
                    ? t`Metallic for ${selectedName}`
                    : t`Reflection for ${selectedName}`
                  : which === 'metallic'
                    ? t`Metallic (select a material swatch first)`
                    : t`Reflection (select a material swatch first)`
              }
              style={{
                flex: 1,
                opacity: selectedMaterialInfo === undefined ? 0.4 : 1,
                cursor: selectedMaterialInfo === undefined ? 'not-allowed' : 'pointer',
              }}
            />
            <span style={{ width: '32px', textAlign: 'end', color: 'var(--text-tertiary, #aaa)' }}>
              {percent}%
            </span>
          </div>
        )
      })}

      {/* Edit material — the selected swatch's colour, image and tile size. */}
      {editable && (
        <>
          <div style={{ borderTop: '1px solid var(--border-hairline, #444)', margin: '2px 0' }} />
          <div ref={editHeaderRef}>
            <SubPaneHeader
              label={t`Edit — ${selectedName}`}
              expanded={editOpen}
              onToggle={() => setEditOpen((v) => !v)}
            />
          </div>
          {editOpen && (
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
                {selTextured && (
                  <button
                    type="button"
                    aria-pressed={keepRatio}
                    aria-label={t`Keep the tile's proportions`}
                    title={t`Keep the tile's proportions`}
                    onClick={() => setKeepRatio((v) => !v)}
                    style={{ ...BTN_STYLE, width: 'auto', padding: '1px 4px', opacity: keepRatio ? 1 : 0.5 }}
                  >
                    ⛓
                  </button>
                )}
              </div>
              {(tileWBad || tileHBad) && (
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
                  title={busyReason}
                  onClick={() => replaceInputRef.current?.click()}
                >
                  {selTextured ? <Trans>Replace image…</Trans> : <Trans>Add image…</Trans>}
                </button>
                {selTextured && (
                  <button
                    type="button"
                    style={BTN_STYLE}
                    disabled={busy}
                    title={busyReason}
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
        </>
      )}

      {/* From Library — the Library's own Materials row: a saved material
          is added to this palette from there. */}
      {onOpenLibraryMaterials !== undefined && libraryStore().available() && (
        <button
          style={BTN_STYLE}
          disabled={busy}
          title={busyReason ?? t`Show the materials saved in your Library`}
          onClick={onOpenLibraryMaterials}
        >
          <Trans>From Library…</Trans>
        </button>
      )}

      {/* Save to Library — real (non-sentinel) material only, and only
          with a working library backend (desktop, or a browser with
          origin-private storage). */}
      {selectedMaterialInfo !== undefined && onSaveToLibrary !== undefined && libraryStore().available() && (
        <button
          style={BTN_STYLE}
          disabled={busy}
          title={busyReason}
          onClick={() => onSaveToLibrary(currentMaterialId)}
        >
          <Trans>Save to Library</Trans>
        </button>
      )}

      {/* Divider */}
      <div style={{ borderTop: '1px solid var(--border-hairline, #444)', margin: '2px 0' }} />

      {/* Add color */}
      <SubPaneHeader label={t`Add color`} expanded={colorOpen} onToggle={() => setColorOpen((v) => !v)} />
      {colorOpen && (
        <>
          <input
            ref={newColorNameInputRef}
            type="text"
            value={newColorName}
            readOnly={busy}
            onChange={(e) => setNewColorName(e.target.value)}
            placeholder={t`Name…`}
            style={INPUT_STYLE}
            onKeyDown={(e) => { if (isComposingKey(e)) return; if (e.key === 'Enter') handleAddColor() }}
          />
          <div style={{ position: 'relative', width: '100%', height: '24px' }}>
            <input
              type="color"
              value={newColorHex ?? '#4488cc'}
              onClick={(e) => {
                // Picking exactly the #4488cc seed on first open fires no
                // input/change event (native same-value dedup + React's value
                // tracker), which would otherwise leave newColorHex stuck at
                // null with no feedback and "+ Add color" permanently
                // disabled. 'click' fires on activation (and on keyboard
                // activation of a native input too), so treat activation
                // itself as "chosen" the first time — onChange still refines
                // it if the user picks something else. Opening then
                // cancelling the OS picker counts the seed as chosen, which
                // is acceptable and predictable next to the alternative.
                if (newColorHex === null) setNewColorHex(e.currentTarget.value)
              }}
              onChange={(e) => setNewColorHex(e.target.value)}
              aria-label={t`Choose color`}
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
            {newColorHex === null && (
              // Un-chosen prompt state: fully covers the native swatch (which
              // would otherwise render the #4488cc seed as if already
              // "chosen") with a neutral, dashed-outline placeholder.
              // pointerEvents: 'none' lets clicks pass through to the native
              // input beneath, which still opens the OS color picker.
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  borderRadius: '3px',
                  border: '1px dashed var(--border-strong, #555)',
                  background: 'var(--surface-input, #444)',
                  color: 'var(--text-faint, #888)',
                  fontSize: '10px',
                  fontFamily: 'monospace',
                }}
              >
                <Trans>Choose color…</Trans>
              </div>
            )}
          </div>
          <button
            style={{
              ...BTN_STYLE,
              opacity: newColorHex === null ? 0.5 : 1,
              cursor: newColorHex === null ? 'not-allowed' : 'pointer',
            }}
            disabled={newColorHex === null || busy}
            title={busyReason}
            onClick={handleAddColor}
          >
            <Trans>+ Add color</Trans>
          </button>
        </>
      )}

      {/* Add texture */}
      <div style={{ borderTop: '1px solid var(--border-hairline, #444)', margin: '2px 0' }} />
      <SubPaneHeader label={t`Add texture`} expanded={textureOpen} onToggle={() => setTextureOpen((v) => !v)} />
      {textureOpen && (
        <>
          <input
            type="text"
            value={texName}
            readOnly={busy}
            onChange={(e) => setTexName(e.target.value)}
            placeholder={t`Name…`}
            style={INPUT_STYLE}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => setPendingFile(e.target.files?.[0] ?? null)}
            style={{ fontSize: '10px', color: 'var(--text-tertiary, #aaa)' }}
          />
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
            <span style={{ color: 'var(--text-faint, #888)', flexShrink: 0 }}>{t({ comment: 'Abbreviation for width, label beside the texture width field', message: 'W:' })}</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={t`Texture width`}
              value={texWorldW}
              readOnly={busy}
              onChange={(e) => setTexWorldW(e.target.value)}
              style={{ ...INPUT_STYLE, width: '60px' }}
            />
            <span style={{ color: 'var(--text-faint, #888)', flexShrink: 0 }}>{t({ comment: 'Abbreviation for height, label beside the texture height field', message: 'H:' })}</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={t`Texture height`}
              value={texWorldH}
              readOnly={busy}
              onChange={(e) => setTexWorldH(e.target.value)}
              style={{ ...INPUT_STYLE, width: '60px' }}
            />
          </div>
          {pendingFile !== null && (
            <span style={{ color: 'var(--text-tertiary, #aaa)', fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {pendingFile.name}
            </span>
          )}
          {texError !== null && (
            <span style={{ color: 'var(--status-leaky)', fontSize: '10px' }}>{texError}</span>
          )}
          <button
            style={BTN_STYLE}
            disabled={busy}
            title={busyReason}
            onClick={() => { void handleAddTexture() }}
          >
            <Trans>+ Add texture</Trans>
          </button>
        </>
      )}
    </div>
  )
}

