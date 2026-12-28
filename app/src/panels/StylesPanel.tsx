/**
 * StylesPanel — the Styles section of the tray: how the model is drawn.
 *
 * On top the choice, as pictures: the styles in this model, or the Library's
 * (the ones that come with the app and your own), and a "+" for a new one. A
 * click shows one; a Library style is copied into the model by that. Below,
 * on a surface of its own, the active style in seven tabs. Every change shows
 * at once, and a setting that has no effect as things stand is not there.
 *
 * All state and every write is `styles/useStyles.ts`; the panel draws it.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  DEFAULT_STYLE,
  FACE_MODES,
  GROUND_PATTERNS,
  MARK_PLACES,
  MAX_WATERMARKS,
  PAPERS,
  STROKES,
  backdropColor,
  styleTheme,
  type FaceMode,
  type GroundPattern,
  type Hex,
  type MarkPlace,
  type Paper,
  type Stroke,
  type StyleSettings,
  type Watermark,
} from '../styles/styleSettings'
import { copyName } from '../materials/copyName'
import { BUILTIN_STYLES, STYLE_GROUPS, builtinSettings, type BuiltinStyle } from '../styles/builtinStyles'
import { styleThumbnail } from '../styles/styleThumbnails'
import type { StyleEntry, StylesController } from '../styles/useStyles'
import type { PictureSource } from '../viewport/styleView'
import type { LibraryStyleRow } from '../styles/libraryStyles'
import { InlineIcon } from './InlineIcon'
import fillSvg from '@material-symbols/svg-400/outlined/format_color_fill.svg?raw'
import lineStyleSvg from '@material-symbols/svg-400/outlined/line_weight.svg?raw'
import wallpaperSvg from '@material-symbols/svg-400/outlined/wallpaper.svg?raw'
import landscapeSvg from '@material-symbols/svg-400/outlined/landscape.svg?raw'
import watermarkSvg from '@material-symbols/svg-400/outlined/branding_watermark.svg?raw'
import { useBusyReason } from './busyReason'
import { tipProps } from './QuickTips'
import { AddButton, EditSection, IconButton, NameField } from './collectionParts'
import copySvg from '@material-symbols/svg-400/outlined/content_copy.svg?raw'
import deleteSvg from '@material-symbols/svg-400/outlined/delete.svg?raw'
import saveSvg from '@material-symbols/svg-400/outlined/library_add.svg?raw'
import resetSvg from '@material-symbols/svg-400/outlined/restart_alt.svg?raw'
import { DARK_AXIS_COLORS, LIGHT_AXIS_COLORS } from '../viewport/axisColors'

export interface StylesPanelProps {
  styles: StylesController
  /** The user's own styles in the Library, by name. */
  library: LibraryStyleRow[]
  /** Take a Library style into the model and show it. */
  onTakeLibraryStyle: (row: LibraryStyleRow) => void
  /** Save a style of the model as a Library item; absent where there is no
   *  Library. */
  onSaveToLibrary?: (entry: StyleEntry) => void
  /** Line the camera up with the background picture. */
  onMatchPicture?: () => void
  /** Put the camera back where it matches the picture. */
  onBackToPicture?: () => void
}

/** The three axes from one point, and a box cut open: Material has neither. */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- SVG source
const AXES_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path d="M440-880h80v393l300 173-40 69-300-173-300 173-40-69 300-173zM370-770l110-150 110 150zM840-420l66 172-184 18zM120-420l118 190-184-18z"/></svg>'
// oxlint-disable-next-line lingui/no-unlocalized-strings -- SVG source
const SECTION_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path fill-rule="evenodd" d="M160-520h640v400H160zM240-440v240h480v-240z"/><path d="M240-440h480v90L570-200H450l270-270v-20zM240-440h110L240-330zM460-440h110L330-200H240v-20z"/><path d="M60-660h160v80H60zM300-660h160v80H300zM540-660h160v80H540zM780-660h120v80H780z"/></svg>'

type Tab = 'faces' | 'edges' | 'axes' | 'background' | 'ground' | 'marks' | 'section'
const TABS: readonly { id: Tab; label: MessageDescriptor; icon: string }[] = [
  { id: 'faces', label: msg`Colors`, icon: fillSvg },
  { id: 'edges', label: msg`Lines`, icon: lineStyleSvg },
  { id: 'axes', label: msg`Axes and grid`, icon: AXES_SVG },
  { id: 'background', label: msg`Background`, icon: wallpaperSvg },
  { id: 'ground', label: msg`Sky and ground`, icon: landscapeSvg },
  { id: 'marks', label: msg`Watermarks`, icon: watermarkSvg },
  { id: 'section', label: msg`Section`, icon: SECTION_SVG },
]

const FACE_LABEL: Record<FaceMode, MessageDescriptor> = {
  material: msg`Materials`, single: msg`One color`, axis: msg`By axis`, tag: msg`By tag`, hidden: msg`Lines only`,
}
const STROKE_LABEL: Record<Stroke, MessageDescriptor> = {
  clean: msg`Clean`, pencil: msg`Pencil`, chalk: msg`Chalk`, crayon: msg`Crayon`, ink: msg`Ink`, marker: msg`Marker`,
}
const PAPER_LABEL: Record<Paper, MessageDescriptor> = {
  none: msg`Plain`, paper: msg`Drawing paper`, kraft: msg`Kraft paper`, board: msg`Board`, grid: msg`Squared`, graph: msg`Graph paper`, dots: msg`Dotted`, canvas: msg`Canvas`,
}
const GROUND_LABEL: Record<GroundPattern, MessageDescriptor> = {
  none: msg`Plain`, grass: msg`Grass`, snow: msg`Snow`, sand: msg`Sand`, planks: msg`Floor boards`, tiles: msg`Tiles`, asphalt: msg`Asphalt`, water: msg`Water`,
}
const PLACE_LABEL: Record<MarkPlace, MessageDescriptor> = {
  fill: msg`Whole view`, tile: msg`Tiled`,
  'top-left': msg`Top left`, top: msg`Top`, 'top-right': msg`Top right`,
  left: msg`Left`, center: msg`Center`, right: msg`Right`,
  'bottom-left': msg`Bottom left`, bottom: msg`Bottom`, 'bottom-right': msg`Bottom right`,
}

const FAINT = 'var(--text-tertiary, #aaa)'
const BUTTON: CSSProperties = {
  background: 'var(--surface-input, #2a2a2a)', color: 'var(--text-secondary, #ccc)', border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer', fontFamily: 'inherit',
}
const FIELD: CSSProperties = {
  background: 'var(--surface-input, #1e1e1e)', color: 'var(--text-primary, #eee)', border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px', padding: '2px 4px', fontSize: '11px', fontFamily: 'inherit', minWidth: 0,
}

// ------------------------------------------------------------- small controls

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '22px' }}>
      <label htmlFor={id} style={{ width: '86px', flexShrink: 0, color: FAINT, fontSize: '10px' }}>{label}</label>
      {children(id)}
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '20px', fontSize: '11px' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ margin: 0 }} />
      {label}
    </label>
  )
}

function Color({ label, value, onChange }: { label: string; value: Hex; onChange: (c: Hex) => void }) {
  return (
    <Row label={label}>
      {(id) => (
        <input
          id={id}
          type="color"
          value={value}
         
          onChange={(e) => onChange(e.target.value as Hex)}
          style={{ flex: 1, height: '20px', padding: 0, border: '1px solid var(--border-strong, #555)', borderRadius: '3px', cursor: 'pointer' }}
        />
      )}
    </Row>
  )
}

function Slider({ label, value, min, max, step, show, onChange }: {
  label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onChange: (v: number) => void
}) {
  return (
    <Row label={label}>
      {(id) => (
        <>
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
           
            aria-valuetext={show(value)}
            onChange={(e) => onChange(Number(e.target.value))}
            style={{ flex: 1, minWidth: 0, margin: 0 }}
          />
          <span style={{ width: '38px', textAlign: 'end', color: FAINT, fontSize: '10px' }}>{show(value)}</span>
        </>
      )}
    </Row>
  )
}

function Choice<T extends string>({ label, value, options, labels, onChange }: {
  label: string; value: T; options: readonly T[]; labels: Record<T, MessageDescriptor>; onChange: (v: T) => void
}) {
  const { i18n } = useLingui()
  return (
    <Row label={label}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} style={{ ...FIELD, flex: 1 }}>
          {options.map((o) => <option key={o} value={o}>{i18n._(labels[o])}</option>)}
        </select>
      )}
    </Row>
  )
}

/** A picture to choose: a button that opens the file dialog and takes a
 *  dropped file. */
function PictureButton({ children, onPick }: { children: ReactNode; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        style={{ ...BUTTON, flex: 1 }}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files[0]
          if (file !== undefined) onPick(file)
        }}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        data-style-picture
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file !== undefined) onPick(file)
          e.target.value = ''
        }}
      />
    </>
  )
}

// ---------------------------------------------------------------------- tiles

/** Follows the picture of a style, which is drawn when the app is idle. */
function useThumbnail(style: StyleSettings, pictures: PictureSource): string | null {
  const key = JSON.stringify(style)
  const [url, setUrl] = useState<{ key: string; url: string | null }>({ key: '', url: null })
  useEffect(() => {
    let live = true
    const have = styleThumbnail(style, pictures, (u) => { if (live) setUrl({ key, url: u }) })
    if (have !== null) setUrl({ key, url: have })
    return () => { live = false }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `key` is the style as text
  }, [key, pictures])
  // While a new one is drawn the old picture stays.
  return url.url
}

function Tile({ name, style, active, pictures, onClick, title }: {
  name: string; style: StyleSettings; active: boolean; pictures: PictureSource; onClick: () => void; title?: string
}) {
  const url = useThumbnail(style, pictures)
  const plain = backdropColor(style)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      {...tipProps(title ?? name)}
      data-style-tile={name}
      style={{
        display: 'flex', flexDirection: 'column', gap: '2px', padding: '2px', cursor: 'pointer', minWidth: 0, fontFamily: 'inherit',
        background: active ? 'var(--accent-tint-18)' : 'none', borderRadius: '5px',
        border: active ? '1px solid var(--accent-border)' : '1px solid transparent',
      }}
    >
      <span style={{ display: 'block', width: '100%', aspectRatio: '3 / 2', borderRadius: '3px', background: plain, overflow: 'hidden' }}>
        {url !== null && <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }} />}
      </span>
      <span style={{ fontSize: '10px', color: active ? 'var(--accent-text-strong)' : 'var(--text-secondary, #ccc)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%', textAlign: 'center' }}>{name}</span>
    </button>
  )
}

const GRID: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(62px, 1fr))', gap: '3px' }

// ------------------------------------------------------------------ the panel

export function StylesPanel({ styles, library, onTakeLibraryStyle, onSaveToLibrary, onMatchPicture, onBackToPicture }: StylesPanelProps) {
  const { t, i18n } = useLingui()
  const busyReason = useBusyReason()
  const [source, setSource] = useState<'model' | 'library'>(styles.entries.length > 0 ? 'model' : 'library')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Tab>('faces')
  const [nameFocus, setNameFocus] = useState(0)
  const nameFocused = useRef(0)
  const [pictureError, setPictureError] = useState(false)
  const { active } = styles
  const s = active?.settings ?? null
  useEffect(() => {
    setPictureError(false)
  }, [active?.id])

  const wanted = query.trim().toLocaleLowerCase()
  const presets = useMemo(
    () => BUILTIN_STYLES.map((b) => ({ b, name: i18n._(b.name), settings: builtinSettings(b) })),
    [i18n],
  )
  const hits = (name: string): boolean => wanted === '' || name.toLocaleLowerCase().includes(wanted)
  const own = library.filter((r) => hits(r.name))
  const found = presets.filter((p) => hits(p.name))

  const set = (patch: (draft: StyleSettings) => StyleSettings): void => {
    if (s !== null) styles.change(patch(s))
  }
  const pick = (use: (name: string) => StyleSettings) => (file: File): void => {
    void styles.addImage(file).then((name) => {
      setPictureError(name === null)
      if (name !== null) styles.change(use(name))
    })
  }
  const takePreset = (b: BuiltinStyle, name: string): void => styles.takeBuiltin(b, name)

  return (
    <fieldset
      disabled={busyReason !== undefined}
      title={busyReason}
      data-styles-panel
      style={{ border: 'none', margin: 0, padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11px' }}
    >
      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
      <div role="tablist" aria-label={t`Which styles`} style={{ display: 'flex', gap: '4px', flex: 1, minWidth: 0 }}>
        {([['model', t`In this model`], ['library', t`Library`]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={source === id}
            {...tipProps(id === 'model' ? t`The styles this file holds` : t`The styles that come with Hefty, and your own`)}
            onClick={() => setSource(id)}
            style={{ ...BUTTON, flex: 1, ...(source === id ? { background: 'var(--accent-tint-18)', color: 'var(--accent-text-strong)', border: '1px solid var(--accent-border)' } : {}) }}
          >
            {label}
          </button>
        ))}
      </div>
        <AddButton
          label={t`New style`}
          busyReason={busyReason}
          choices={[{
            label: t`New style`,
            run: () => {
              styles.create(copyName('', new Set(styles.entries.map((e) => e.name)), (_, n) => t`Style ${n}`))
              setSource('model')
              setNameFocus((n) => n + 1)
            },
          }]}
        />
      </div>

      {source === 'model' ? (
        <div style={GRID} role="group" aria-label={t`Styles in this model`}>
          <Tile name={t`Hefty default`} title={t`Hefty default: the look without a style. Always here.`} style={DEFAULT_STYLE} active={active === null} pictures={styles.pictures} onClick={() => styles.activate(null)} />
          {styles.fromFile !== null && (
            <Tile name={t`From the file`} title={t`The look the SketchUp file was saved with`} style={styles.fromFile} active={false} pictures={styles.pictures} onClick={() => styles.takeFromFile(t`From the file`)} />
          )}
          {styles.entries.map((e) => (
            <Tile key={e.id} name={e.name} style={e.settings} active={active?.id === e.id} pictures={styles.pictures} onClick={() => styles.activate(e.id)} />
          ))}
        </div>
      ) : (
        <>
          <input
            type="search"
            value={query}
            placeholder={t`Find a style…`}
            aria-label={t`Find a style`}
            onChange={(e) => setQuery(e.target.value)}
            style={{ ...FIELD, width: '100%', boxSizing: 'border-box', padding: '3px 6px' }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '300px', overflowY: 'auto' }}>
            {own.length > 0 && (
              <Group label={t`My styles`}>
                {own.map((r) => <Tile key={r.fileName} name={r.name} style={r.settings} active={false} pictures={r.pictures} onClick={() => onTakeLibraryStyle(r)} />)}
              </Group>
            )}
            {STYLE_GROUPS.map((g) => {
              const of = found.filter((p) => p.b.group === g.id)
              return of.length === 0 ? null : (
                <Group key={g.id} label={i18n._(g.label)}>
                  {of.map(({ b, name, settings }) => (
                    <Tile key={b.id} name={name} style={settings} active={styles.origin?.id === b.id && !styles.changed} pictures={styles.pictures} onClick={() => takePreset(b, name)} />
                  ))}
                </Group>
              )
            })}
            {own.length + found.length === 0 && <div style={{ color: FAINT, padding: '4px 0' }}><Trans>No style has that name.</Trans></div>}
          </div>
        </>
      )}

      {active === null || s === null ? (
        <EditSection name={<span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}><Trans>Choose a style to change its colors, lines, and background.</Trans></span>} />
      ) : (
        <EditSection
          name={
            <NameField
              key={active.id}
              label={t`Name of the style`}
              value={active.name}
              onCommit={(name) => {
                styles.rename(active.id, name)
                return true
              }}
              focusKey={nameFocus}
              focusedKey={nameFocused}
            />
          }
          actions={
            <>
              {styles.changed && <IconButton icon={resetSvg} label={t`Reset`} tip={t`Undo your changes to this style`} busyReason={busyReason} onClick={styles.reset} />}
              <IconButton
                icon={copySvg}
                label={t`Duplicate`}
                tip={t`Make a copy of this style in the model`}
                busyReason={busyReason}
                onClick={() => {
                  styles.duplicate(active.id)
                  setSource('model')
                  setNameFocus((n) => n + 1)
                }}
              />
              {onSaveToLibrary !== undefined && (
                <IconButton icon={saveSvg} label={t`Save to Library`} tip={t`Keep this style for other models`} busyReason={busyReason} onClick={() => { styles.flush(); onSaveToLibrary(active) }} />
              )}
              <IconButton icon={deleteSvg} label={t`Delete`} tip={t`Remove this style from the model`} busyReason={busyReason} onClick={() => styles.remove(active.id)} />
            </>
          }
        >
          <div role="tablist" aria-label={t`Parts of the style`} style={{ display: 'flex', gap: '2px' }}>
            {TABS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={tab === x.id}
                aria-label={i18n._(x.label)}
                {...tipProps(i18n._(x.label))}
                onClick={() => setTab(x.id)}
                style={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', height: '26px', padding: 0, cursor: 'pointer',
                  background: tab === x.id ? 'var(--accent-tint-18)' : 'none', borderRadius: 'var(--radius-control, 6px)',
                  border: tab === x.id ? '1px solid var(--accent-border)' : '1px solid transparent',
                  color: tab === x.id ? 'var(--accent-text-strong)' : 'var(--text-secondary, #ccc)',
                }}
              >
                <InlineIcon svg={x.icon} size={17} />
              </button>
            ))}
          </div>

          <div role="tabpanel" aria-label={i18n._(TABS.find((x) => x.id === tab)!.label)} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ color: FAINT, fontSize: '10px' }}>{i18n._(TABS.find((x) => x.id === tab)!.label)}</div>
            {tab === 'faces' && <FacesTab s={s} set={set} />}
            {tab === 'edges' && <EdgesTab s={s} set={set} />}
            {tab === 'axes' && <AxesTab s={s} set={set} />}
            {tab === 'background' && (
              <BackgroundTab s={s} set={set} onPick={pick((image) => ({ ...s, background: { ...s.background, picture: { image, fit: 'cover', opacity: 1, camera: null, match: null } } }))} onMatchPicture={onMatchPicture} onBackToPicture={onBackToPicture} />
            )}
            {tab === 'ground' && <GroundTab s={s} set={set} />}
            {tab === 'marks' && (
              <MarksTab
                s={s}
                set={set}
                onPick={pick((image) => ({ ...s, watermarks: [...s.watermarks, { image, place: 'bottom-right', size: 0.2, opacity: 1, front: true }] }))}
              />
            )}
            {tab === 'section' && <SectionTab s={s} set={set} />}
            {pictureError && <div role="alert" style={{ color: 'var(--scene-delete-text)' }}><Trans>This file is no picture Hefty can read. Choose a PNG or JPEG.</Trans></div>}
          </div>
        </EditSection>
      )}
    </fieldset>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label}>
      <div style={{ color: FAINT, fontSize: '10px', padding: '2px 0' }}>{label}</div>
      <div style={GRID}>{children}</div>
    </section>
  )
}

// ----------------------------------------------------------------------- tabs

interface TabProps {
  s: StyleSettings
  set: (patch: (s: StyleSettings) => StyleSettings) => void
}

function usePercent(): (v: number) => string {
  const { t } = useLingui()
  return (v) => {
    const n = Math.round(v * 100)
    return t`${n}%`
  }
}
function usePixels(): (v: number) => string {
  const { t, i18n } = useLingui()
  return (v) => {
    const n = i18n.number(v)
    return t`${n} px`
  }
}

function FacesTab({ s, set }: TabProps) {
  const { t } = useLingui()
  const percent = usePercent()
  const faces = (patch: Partial<StyleSettings['faces']>) => set((d) => ({ ...d, faces: { ...d.faces, ...patch } }))
  const { mode } = s.faces
  return (
    <>
      <Choice label={t`Faces`} value={mode} options={FACE_MODES} labels={FACE_LABEL} onChange={(v) => faces({ mode: v })} />
      {mode === 'single' && (
        <>
          <Color label={t`Front color`} value={s.faces.front} onChange={(front) => faces({ front })} />
          <Color label={t`Back color`} value={s.faces.back} onChange={(back) => faces({ back })} />
        </>
      )}
      {mode === 'material' && <Slider label={t`Saturation`} value={s.faces.saturation} min={0} max={1} step={0.05} show={percent} onChange={(saturation) => faces({ saturation })} />}
      {mode !== 'hidden' && <Slider label={t`Shading`} value={s.faces.shade} min={0} max={1} step={0.05} show={percent} onChange={(shade) => faces({ shade })} />}
      {mode !== 'material' && <Check label={t`Keep transparent materials`} checked={s.faces.glass} onChange={(glass) => faces({ glass })} />}
    </>
  )
}

function EdgesTab({ s, set }: TabProps) {
  const { t } = useLingui()
  const px = usePixels()
  const edges = (patch: Partial<StyleSettings['edges']>) => set((d) => ({ ...d, edges: { ...d.edges, ...patch } }))
  const none = !s.edges.show && s.edges.outline === 0
  return (
    <>
      <Check label={t`Show edges`} checked={s.edges.show} onChange={(show) => edges({ show })} />
      {s.edges.show && <Slider label={t`Width`} value={s.edges.width} min={0.5} max={8} step={0.5} show={px} onChange={(width) => edges({ width })} />}
      <Slider label={t`Outline`} value={s.edges.outline} min={0} max={12} step={0.5} show={px} onChange={(outline) => edges({ outline })} />
      {!none && <Color label={t`Color`} value={s.edges.color} onChange={(color) => edges({ color })} />}
      {s.edges.show && <Check label={t`Edges along an axis take its color`} checked={s.edges.byAxis} onChange={(byAxis) => edges({ byAxis })} />}
      {!none && <Choice label={t`Stroke`} value={s.edges.stroke} options={STROKES} labels={STROKE_LABEL} onChange={(stroke) => edges({ stroke })} />}
    </>
  )
}

const AXES_SHOWN = ['view', 'on', 'off'] as const
const AXES_SHOWN_LABEL: Record<(typeof AXES_SHOWN)[number], MessageDescriptor> = {
  view: msg`As in the View menu`, on: msg`On`, off: msg`Off`,
}

function AxesTab({ s, set }: TabProps) {
  const { t } = useLingui()
  const axes = (patch: Partial<StyleSettings['axes']>) => set((d) => ({ ...d, axes: { ...d.axes, ...patch } }))
  const { show, x, y, z } = s.axes
  const own = x !== null || y !== null || z !== null
  // Where the theme's colors stand: what a color of one's own starts from.
  const css = (i: 0 | 1 | 2): Hex => `#${(styleTheme(s) === 'light' ? LIGHT_AXIS_COLORS : DARK_AXIS_COLORS)[i].toString(16).padStart(6, '0')}`
  return (
    <>
      <Choice
        label={t`Axes`}
        value={show === null ? 'view' : show ? 'on' : 'off'}
        options={AXES_SHOWN}
        labels={AXES_SHOWN_LABEL}
        onChange={(v) => axes({ show: v === 'view' ? null : v === 'on' })}
      />
      <Color label={t`Red axis`} value={x ?? css(0)} onChange={(c) => axes({ x: c })} />
      <Color label={t`Green axis`} value={y ?? css(1)} onChange={(c) => axes({ y: c })} />
      <Color label={t`Blue axis`} value={z ?? css(2)} onChange={(c) => axes({ z: c })} />
      {own && <button type="button" style={{ ...BUTTON, alignSelf: 'flex-start' }} {...tipProps(t`Red, green, and blue as usual`)} onClick={() => axes({ x: null, y: null, z: null })}><Trans>Standard colors</Trans></button>}
      <Choice
        label={t`Ground grid`}
        value={s.grid.show === null ? 'view' : s.grid.show ? 'on' : 'off'}
        options={AXES_SHOWN}
        labels={AXES_SHOWN_LABEL}
        onChange={(v) => set((d) => ({ ...d, grid: { show: v === 'view' ? null : v === 'on' } }))}
      />
    </>
  )
}

function BackgroundTab({ s, set, onPick, onMatchPicture, onBackToPicture }: TabProps & { onPick: (file: File) => void; onMatchPicture?: () => void; onBackToPicture?: () => void }) {
  const { t } = useLingui()
  const percent = usePercent()
  const bg = (patch: Partial<StyleSettings['background']>) => set((d) => ({ ...d, background: { ...d.background, ...patch } }))
  const { picture } = s.background
  return (
    <>
      <Color label={t`Color`} value={s.background.color} onChange={(color) => bg({ color })} />
      <Check label={t`Second color at the bottom`} checked={s.background.bottom !== null} onChange={(on) => bg({ bottom: on ? s.background.color : null })} />
      {s.background.bottom !== null && <Color label={t`Bottom`} value={s.background.bottom} onChange={(bottom) => bg({ bottom })} />}
      <Choice label={t`Paper`} value={s.background.paper} options={PAPERS} labels={PAPER_LABEL} onChange={(paper) => bg({ paper })} />
      {s.background.paper !== 'none' && <Color label={t`Pattern`} value={s.background.ink} onChange={(ink) => bg({ ink })} />}
      <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
        <PictureButton onPick={onPick}>{picture === null ? <Trans>Choose a picture…</Trans> : <Trans>Replace picture…</Trans>}</PictureButton>
        {picture !== null && <button type="button" style={BUTTON} {...tipProps(t`Take the picture out of the background`)} onClick={() => bg({ picture: null })}><Trans>Remove</Trans></button>}
      </div>
      {picture !== null && (
        <>
          <Slider label={t`Opacity`} value={picture.opacity} min={0} max={1} step={0.05} show={percent} onChange={(opacity) => bg({ picture: { ...picture, opacity } })} />
          <Check label={t`Show the whole picture`} checked={picture.fit === 'contain'} onChange={(on) => bg({ picture: { ...picture, fit: on ? 'contain' : 'cover' } })} />
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {onMatchPicture !== undefined && <button type="button" style={{ ...BUTTON, flex: '1 0 auto' }} onClick={onMatchPicture}><Trans>Line up with the picture…</Trans></button>}
            {onBackToPicture !== undefined && picture.camera !== null && <button type="button" style={{ ...BUTTON, flex: '1 0 auto' }} {...tipProps(t`Go to the view the picture was taken from`)} onClick={onBackToPicture}><Trans>Back to the picture</Trans></button>}
          </div>
        </>
      )}
    </>
  )
}

function GroundTab({ s, set }: TabProps) {
  const { t } = useLingui()
  const percent = usePercent()
  const sky = (patch: Partial<StyleSettings['sky']>) => set((d) => ({ ...d, sky: { ...d.sky, ...patch } }))
  const ground = (patch: Partial<StyleSettings['ground']>) => set((d) => ({ ...d, ground: { ...d.ground, ...patch } }))
  return (
    <>
      <Check label={t`Show a sky`} checked={s.sky.show} onChange={(show) => sky({ show })} />
      {s.sky.show && (
        <>
          <Color label={t`Sky`} value={s.sky.color} onChange={(color) => sky({ color })} />
          <Color label={t`Horizon`} value={s.sky.horizon} onChange={(horizon) => sky({ horizon })} />
        </>
      )}
      <Check label={t`Show a ground`} checked={s.ground.show} onChange={(show) => ground({ show })} />
      {s.ground.show && (
        <>
          <Color label={t`Ground`} value={s.ground.color} onChange={(color) => ground({ color })} />
          <Choice label={t`Surface`} value={s.ground.pattern} options={GROUND_PATTERNS} labels={GROUND_LABEL} onChange={(pattern) => ground({ pattern })} />
          <Slider label={t`Opacity`} value={s.ground.opacity} min={0} max={1} step={0.05} show={percent} onChange={(opacity) => ground({ opacity })} />
        </>
      )}
    </>
  )
}

function MarksTab({ s, set, onPick }: TabProps & { onPick: (file: File) => void }) {
  const { t } = useLingui()
  const percent = usePercent()
  const at = (i: number, patch: Partial<Watermark>) => set((d) => ({ ...d, watermarks: d.watermarks.map((w, k) => (k === i ? { ...w, ...patch } : w)) }))
  return (
    <>
      {s.watermarks.map((w, i) => {
        const n = i + 1
        return (
          <section key={i} aria-label={t`Watermark ${n}`} style={{ display: 'flex', flexDirection: 'column', gap: '3px', borderBottom: '1px solid var(--border-hairline, #444)', paddingBottom: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <span style={{ flex: 1, fontWeight: 'bold' }}><Trans>Watermark {n}</Trans></span>
              <button type="button" style={BUTTON} aria-label={t`Remove watermark ${n}`} {...tipProps(t`Remove watermark ${n}`)} onClick={() => set((d) => ({ ...d, watermarks: d.watermarks.filter((_, k) => k !== i) }))}><Trans>Remove</Trans></button>
            </div>
            <Choice label={t`Position`} value={w.place} options={MARK_PLACES} labels={PLACE_LABEL} onChange={(place) => at(i, { place })} />
            {w.place !== 'fill' && <Slider label={t`Size`} value={w.size} min={0.02} max={1} step={0.02} show={percent} onChange={(size) => at(i, { size })} />}
            <Slider label={t`Opacity`} value={w.opacity} min={0} max={1} step={0.05} show={percent} onChange={(opacity) => at(i, { opacity })} />
            <Check label={t`In front of the model`} checked={w.front} onChange={(front) => at(i, { front })} />
          </section>
        )
      })}
      {s.watermarks.length < MAX_WATERMARKS && (
        <div style={{ display: 'flex' }}>
          <PictureButton onPick={onPick}>{s.watermarks.length === 0 ? <Trans>Add a watermark…</Trans> : <Trans>Add another watermark…</Trans>}</PictureButton>
        </div>
      )}
    </>
  )
}

function SectionTab({ s, set }: TabProps) {
  const { t } = useLingui()
  const px = usePixels()
  const section = (patch: Partial<StyleSettings['section']>) => set((d) => ({ ...d, section: { ...d.section, ...patch } }))
  return (
    <>
      <Color label={t`Cut line`} value={s.section.color} onChange={(color) => section({ color })} />
      <Slider label={t`Width`} value={s.section.width} min={1} max={12} step={1} show={px} onChange={(width) => section({ width })} />
      <Check label={t`Fill cut faces`} checked={s.section.fill !== null} onChange={(on) => section({ fill: on ? '#d2443a' : null })} />
      {s.section.fill !== null && <Color label={t`Filling`} value={s.section.fill} onChange={(fill) => section({ fill })} />}
    </>
  )
}
