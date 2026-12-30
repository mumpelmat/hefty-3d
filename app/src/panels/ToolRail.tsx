/**
 * ToolRail — the labeled left tool rail (`03_tool_rail.md`).
 *
 * A vertical rail grouped Draw/Modify/Inspect, every row showing icon + name
 * + keyboard shortcut; compacted (View ▸ Compact Tool Rail, or the chevron at
 * its top) it drops to icons only. Only tools with a `group` in
 * `tools/toolRegistry.ts` get a row here — the rest (Protractor/Slice/Edit
 * Vertex/camera tools) stay reachable via the Tools/Camera menus and the
 * command palette.
 *
 * Radio behavior: exactly one tool is active at a time, driven by the same
 * `activeTool`/`onSelectTool` pair MenuBar.tsx's Draw/Tools/Camera menus use.
 * Only the tool rows live inside the `radiogroup`; the compact toggle, the
 * palette field, and the Library row sit outside it, so assistive tech
 * counts exactly the tools as the group's options.
 */

import { useState, type CSSProperties, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { TOOL_ICON_SVG } from '../tools/toolIcons'
import { isPreviewTool, previewBuild } from '../preview'
import { withPreviewTag } from '../preview/copy'
import { RAIL_GROUPS, RAIL_PAIRS, TOOL_GROUP_LABELS, toolsInGroup, toolSpec, toolLabel, type ToolName } from '../tools/toolRegistry'
import { useKeymap } from '../keymap/useKeymap'
import { railShortcutLabel } from '../keymap/keymap'
import { useIsRtl } from '../i18n/direction'
import { InlineIcon } from './InlineIcon'
import { tipProps } from './QuickTips'
import { BarIcon, LARGE_ICON, useIconSize } from './BarIcon'
import { TEXT_COLOR_ICON, TOOL_COLOR_ICON } from '../tools/colorIcons'
import libraryBooksSvg from '@material-symbols/svg-400/outlined/library_books.svg?raw'
import chevronLeftSvg from '@material-symbols/svg-400/outlined/chevron_left.svg?raw'
import chevronRightSvg from '@material-symbols/svg-400/outlined/chevron_right.svg?raw'
import searchSvg from '@material-symbols/svg-400/outlined/search.svg?raw'
import textFieldsSvg from '@material-symbols/svg-400/outlined/text_fields.svg?raw'
import { ExtraIcon } from './ExtraIcon'
import { extraTip, type ExtraItem } from './extraItems'
import { useBusyBlock } from '../busy/commandClass'

/** Content width of the rail (the container adds its own padding and
 * hairline border): wide shows names and shortcut chips, narrow fits one
 * 16px icon inside a row's own horizontal padding. */
export const RAIL_WIDE_WIDTH = 172
export const RAIL_NARROW_WIDTH = 34
/** A rail icon's size in pixels, unless icons are large. */
const RAIL_ICON = 16
/** The narrow rail with large icons stands them in two columns, so that every
 * tool fits a small window without scrolling. */
const PAIR_PAD = 6
const PAIR_GAP = 3
export const RAIL_PAIR_WIDTH = 2 * (LARGE_ICON + 2 * PAIR_PAD) + PAIR_GAP
const PAIR_GRID: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: `${PAIR_GAP}px` }
const BOTH_COLUMNS: CSSProperties = { gridColumn: '1 / -1' }

function usePaired(narrow: boolean): boolean {
  return useIconSize(RAIL_ICON) === LARGE_ICON && narrow
}

/** A row's padding: closer when the rail has two columns. */
function useRowPadding(narrow: boolean): string {
  return usePaired(narrow) ? `4px ${PAIR_PAD}px` : '6px var(--space-4)'
}

export interface ToolRailProps {
  activeTool: ToolName
  onSelectTool: (name: ToolName) => void
  /** When set, a resting command-palette search field is drawn at the top of
   * the rail (an icon button when narrow). Home of the field on every
   * platform: macOS forced it out of the menu bar — no in-window bar to host
   * it — and the other platforms follow for cross-platform consistency,
   * superseding `04_command_palette.md`'s menu-bar placement. Clicking it
   * opens the palette. */
  onOpenPalette?: () => void
  /** Shortcut label shown in the field's kbd chip (e.g. '⌘/' on macOS
   * desktop, 'Ctrl K' on Windows/Linux/Web). */
  paletteKbd?: string
  /** When set, a LIBRARY section is drawn at the bottom of the rail with one
   * "Library" row — every platform with a working backend
   * (`libraryStore().available()`: desktop, and browsers with
   * origin-private storage); omitted entirely elsewhere rather than shown
   * disabled. */
  onOpenLibrary?: () => void
  /** Whether the Library dialog is currently open — drives the row's
   * `aria-pressed`/highlight, same posture as a tool's active state even
   * though this isn't a tool (no ToolName of its own). */
  libraryOpen?: boolean
  /** A small mark on the Library row, saying something there waits. */
  libraryMark?: ReactNode
  /** Icons-only mode: rows lose their name and shortcut chip, the palette
   * field shrinks to a search icon, group headings become hairline
   * dividers. The rail stays visible and every tool stays one click away;
   * each row's `title` carries its name and shortcut as a tooltip. */
  narrow?: boolean
  /** When set, a chevron at the top of the rail toggles `narrow`. */
  onToggleNarrow?: () => void
  /** Extra groups of buttons drawn after the tools and before Library: each
   *  heads with its label (a divider when `narrow`), and each item is a
   *  plain button, not a tool. */
  extraGroups?: { key: string; label: string; items: ExtraItem[] }[]
  /** Runs an extra group's item the person clicked, by its id. */
  onRunExtra?: (id: string) => void
  /** Draw ▸ 3D Text…, a command among the drawing tools; off while a
   *  component is open, as in the menu. */
  onDrawText?: () => void
  drawTextOff?: boolean
}

/** Resting command-palette field for the top of the rail (all platforms —
 * see `onOpenPalette` above). */
function RailSearchField({ onOpen, kbd }: { onOpen: () => void; kbd: string }) {
  const { t } = useLingui()
  return (
    <button
      onClick={onOpen}
      aria-label={t`Search tools, actions, help`}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3, 8px)',
        width: '100%',
        margin: '0 0 var(--space-3, 8px)',
        padding: '6px var(--space-4, 9px)',
        background: 'var(--surface-input, #14161a)',
        border: '1px solid var(--border-hairline, #3a3a3a)',
        borderRadius: '9px',
        cursor: 'pointer',
        fontFamily: 'var(--font-family-ui)',
      }}
    >
      <span aria-hidden="true" style={{ color: 'var(--text-faint, #888)', fontSize: '13px' }}>⌕</span>
      <span style={{ flex: 1, textAlign: 'start', fontSize: '12.5px', color: 'var(--text-faint, #888)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <Trans>Search…</Trans>
      </span>
      <span
        style={{
          fontFamily: 'var(--font-family-mono)',
          fontSize: 'var(--font-size-kbd, 10px)',
          fontWeight: 600,
          color: 'var(--kbd-text, #9aa3b0)',
          background: 'var(--kbd-bg, rgba(255,255,255,0.07))',
          border: '1px solid var(--kbd-border, rgba(255,255,255,0.08))',
          borderRadius: 'var(--radius-kbd, 4px)',
          padding: '1.5px 5px',
          flexShrink: 0,
        }}
      >
        {kbd}
      </span>
    </button>
  )
}

/** The palette field's narrow-rail form: an icon-only row that opens the
 * same palette, its shortcut carried by the tooltip. */
function RailSearchButton({ onOpen, kbd, paired }: { onOpen: () => void; kbd: string; paired: boolean }) {
  const { t } = useLingui()
  const [hovered, setHovered] = useState(false)
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t`Search tools, actions, help`}
      {...tipProps(t`Search tools, actions, help (${kbd})`)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        // One px less than a tool row's padding, so the hairline border
        // leaves the icon on the same column as the tool icons below.
        padding: paired ? `4px ${PAIR_PAD - 1}px` : '5px calc(var(--space-4) - 1px)',
        margin: paired ? 0 : '0 0 var(--space-3, 8px)',
        width: '100%',
        borderRadius: 'var(--radius-control)',
        border: '1px solid var(--border-hairline)',
        cursor: 'pointer',
        color: 'var(--text-faint)',
        background: hovered ? 'var(--surface-hover)' : 'var(--surface-input)',
      }}
    >
      <BarIcon svg={searchSvg} normal={RAIL_ICON} />
    </button>
  )
}

function ToolIcon({ name }: { name: ToolName }) {
  return <BarIcon svg={TOOL_ICON_SVG[name]} color={TOOL_COLOR_ICON[name]} normal={RAIL_ICON} />
}

function RailWidthToggle({ narrow, onToggle, paired }: { narrow: boolean; onToggle: () => void; paired: boolean }) {
  const { t } = useLingui()
  const rtl = useIsRtl()
  const [hovered, setHovered] = useState(false)
  const label = narrow ? t`Expand tool rail` : t`Compact tool rail`
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={!narrow}
      {...tipProps(label)}
      onClick={() => {
        // The click moves the chevron out from under the pointer (the rail
        // changes width and the chevron re-aligns), and no mouseleave
        // follows a move like that — clear the hover here or its wash sticks.
        setHovered(false)
        onToggle()
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        alignSelf: narrow ? 'center' : 'flex-end',
        display: 'flex',
        padding: '2px',
        borderRadius: 'var(--radius-control)',
        border: 'none',
        cursor: 'pointer',
        color: hovered ? 'var(--text-secondary)' : 'var(--text-faint)',
        background: hovered ? 'var(--surface-hover)' : 'transparent',
        ...(paired ? { justifySelf: 'center' } : { marginBottom: 'var(--space-3, 8px)' }),
      }}
    >
      {/* The chevron points at the edge the rail will move toward, so it
          mirrors with the layout: in RTL the rail sits on the right and
          "compact" points right. */}
      <InlineIcon svg={narrow !== rtl ? chevronRightSvg : chevronLeftSvg} size={18} />
    </button>
  )
}

function GroupHeading({ label, narrow, paired }: { label: string; narrow: boolean; paired: boolean }) {
  // Narrow: a purely visual divider. The group names carry no meaning a
  // screen reader needs (each tool row is labeled on its own), and a
  // separator role inside the radiogroup would be counted among its options.
  if (narrow) {
    return (
      <div
        aria-hidden="true"
        data-rail-divider={label}
        style={{ borderTop: '1px solid var(--border-hairline)', margin: '8px var(--space-4)', ...(paired ? BOTH_COLUMNS : {}) }}
      />
    )
  }
  return (
    <div
      style={{
        fontFamily: 'var(--font-family-mono)',
        fontSize: 'var(--font-size-section-header)',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.12em',
        color: 'var(--text-section)',
        padding: '12px var(--space-4) 6px',
      }}
    >
      {label}
    </div>
  )
}

/** 3D Text… opens a dialog and is no tool: a button among the drawing tools. */
function TextRow({ narrow, off, onRun }: { narrow: boolean; off: boolean; onRun: () => void }) {
  const { t } = useLingui()
  const padding = useRowPadding(narrow)
  const [hovered, setHovered] = useState(false)
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- command id
  const command = 'draw-3d-text'
  const blocked = useBusyBlock(command)
  const shortcut = railShortcutLabel(command)
  const disabled = off || blocked !== undefined
  return (
    <button
      type="button"
      aria-label={t`3D Text…`}
      disabled={disabled}
      {...rowTip(narrow, railTitle(t`3D Text…`, shortcut, false), blocked, disabled)}
      onClick={onRun}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        padding,
        borderRadius: 'var(--radius-control)',
        border: 'none',
        width: '100%',
        textAlign: 'start',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : undefined,
        fontFamily: 'var(--font-family-ui)',
        fontSize: 'var(--font-size-tool-row)',
        color: 'var(--text-secondary)',
        background: hovered && !disabled ? 'var(--surface-hover)' : 'transparent',
      }}
    >
      <BarIcon svg={textFieldsSvg} color={TEXT_COLOR_ICON} normal={RAIL_ICON} />
      {!narrow && (
        <>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t`3D Text…`}</span>
          <KbdChip shortcut={shortcut} active={false} />
        </>
      )}
    </button>
  )
}

/** One extra item as a rail button: named, titled with its note and state,
 *  and inert while disabled. */
function ExtraRow({ item, narrow, onRun }: { item: ExtraItem; narrow: boolean; onRun: (id: string) => void }) {
  const padding = useRowPadding(narrow)
  const [hovered, setHovered] = useState(false)
  const tip = extraTip(item)
  const iconSize = useIconSize(RAIL_ICON)
  return (
    <button
      type="button"
      aria-label={item.label}
      {...rowTip(narrow, tip, undefined, !item.enabled)}
      disabled={!item.enabled}
      onClick={() => onRun(item.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        padding,
        borderRadius: 'var(--radius-control)',
        border: 'none',
        width: '100%',
        textAlign: 'start',
        cursor: item.enabled ? 'pointer' : 'default',
        fontFamily: 'var(--font-family-ui)',
        fontSize: 'var(--font-size-tool-row)',
        fontWeight: 400,
        color: 'var(--text-secondary)',
        background: hovered && item.enabled ? 'var(--surface-hover)' : 'transparent',
        opacity: item.enabled ? 1 : 0.5,
      }}
    >
      <ExtraIcon icon={item.icon} size={iconSize} />
      {!narrow && (
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
      )}
    </button>
  )
}

function KbdChip({ shortcut, active }: { shortcut: string; active: boolean }) {
  if (shortcut === '') return null
  return (
    <span
      // The keys are physical: `⇧L` is pressed shift-then-L whatever the
      // interface language, so the chip keeps its left-to-right order inside
      // a mirrored layout (index.css `.hew-ltr`).
      className="hew-ltr"
      style={{
        fontFamily: 'var(--font-family-mono)',
        fontSize: 'var(--font-size-kbd)',
        fontWeight: 600,
        lineHeight: 1,
        padding: '1.5px 5px',
        borderRadius: 'var(--radius-kbd)',
        whiteSpace: 'nowrap',
        color: active ? 'var(--kbd-active-text)' : 'var(--kbd-text)',
        background: active ? 'var(--kbd-active-bg)' : 'var(--kbd-bg)',
        border: `1px solid ${active ? 'transparent' : 'var(--kbd-border)'}`,
      }}
    >
      {shortcut}
    </span>
  )
}

/** A rail button's tooltip: the name and key, plus the Preview tag on a
 *  Preview feature's tool (preview builds only). */
function railTitle(label: string, shortcut: string, preview: boolean): string {
  const text = shortcut === '' ? label : `${label} (${shortcut})`
  return preview ? withPreviewTag(text) : text
}

/** What a row says at the pointer. An icon alone says its name at once; a row
 *  that shows the name, or one that is off, leaves it to the slower title. */
function rowTip(narrow: boolean, text: string, blocked?: string, off = false): { title?: string; 'data-tip'?: string } {
  return narrow && !off ? tipProps(text, blocked) : { title: blocked ?? text }
}

function ToolRow({
  name,
  active,
  narrow,
  onSelect,
}: {
  name: ToolName
  active: boolean
  narrow: boolean
  onSelect: () => void
}) {
  const padding = useRowPadding(narrow)
  const [hovered, setHovered] = useState(false)
  const shortcut = railShortcutLabel(toolSpec(name).actionId)
  const rtl = useIsRtl()
  const label = toolLabel(name)
  // While the document is held, a blocked tool's tooltip is the reason alone.
  const blocked = useBusyBlock(toolSpec(name).actionId)

  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={label}
      disabled={blocked !== undefined}
      {...rowTip(narrow, railTitle(label, shortcut, previewBuild && isPreviewTool(name)), blocked)}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        padding,
        borderRadius: 'var(--radius-control)',
        border: 'none',
        width: '100%',
        textAlign: 'start',
        cursor: blocked === undefined ? 'pointer' : 'default',
        opacity: blocked === undefined ? undefined : 0.5,
        fontFamily: 'var(--font-family-ui)',
        fontSize: 'var(--font-size-tool-row)',
        fontWeight: active ? 600 : 400,
        color: active ? 'var(--accent-text-on-tint)' : 'var(--text-secondary)',
        background: active ? 'var(--accent-tint-15)' : hovered && blocked === undefined ? 'var(--surface-hover)' : 'transparent',
        // The active marker rides the row's leading edge, which is the right
        // edge in a mirrored layout. A box-shadow cannot be logical, so the
        // signed offset comes from the current direction.
        boxShadow: active ? `inset ${rtl ? -2 : 2}px 0 0 var(--accent-base)` : 'none',
      }}
    >
      <ToolIcon name={name} />
      {!narrow && (
        <>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
          <KbdChip shortcut={shortcut} active={active} />
        </>
      )}
    </button>
  )
}

/** The rail's one non-tool row (LIBRARY section): same layout/styling as
 * `ToolRow`, but keyed on `active`/`onSelect` directly rather than a
 * `ToolName` — the Library dialog is a viewport-level modal, not a
 * registry-driven tool, so it can't reuse `ToolRow`'s `TOOL_ICON_SVG` lookup
 * or the registry's `actionId` shortcut. */
function LibraryRow({ active, narrow, onSelect, mark }: { active: boolean; narrow: boolean; onSelect: () => void; mark: ReactNode }) {
  const { t } = useLingui()
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- command id
  const libraryKbd = railShortcutLabel('open-library')
  const rtl = useIsRtl()
  const padding = useRowPadding(narrow)
  const [hovered, setHovered] = useState(false)
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={t`Library`}
      {...rowTip(narrow, libraryKbd === '' ? t`Library` : t`Library (${libraryKbd})`)}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        padding,
        borderRadius: 'var(--radius-control)',
        border: 'none',
        width: '100%',
        textAlign: 'start',
        cursor: 'pointer',
        fontFamily: 'var(--font-family-ui)',
        fontSize: 'var(--font-size-tool-row)',
        fontWeight: active ? 600 : 400,
        color: active ? 'var(--accent-text-on-tint)' : 'var(--text-secondary)',
        background: active ? 'var(--accent-tint-15)' : hovered ? 'var(--surface-hover)' : 'transparent',
        boxShadow: active ? `inset ${rtl ? -2 : 2}px 0 0 var(--accent-base)` : 'none',
        ...(mark !== undefined && narrow ? { position: 'relative' as const } : {}),
      }}
    >
      {mark !== undefined && narrow && <span style={{ position: 'absolute', top: '4px', insetInlineEnd: '4px', display: 'flex' }}>{mark}</span>}
      <BarIcon svg={libraryBooksSvg} normal={RAIL_ICON} />
      {!narrow && (
        <>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <Trans>Library</Trans>
          </span>
          {mark}
          <KbdChip shortcut={libraryKbd} active={active} />
        </>
      )}
    </button>
  )
}

export function ToolRail({
  activeTool,
  onSelectTool,
  onOpenPalette,
  paletteKbd,
  onOpenLibrary,
  libraryOpen = false,
  libraryMark,
  narrow = false,
  onToggleNarrow,
  extraGroups,
  onRunExtra,
  onDrawText,
  drawTextOff = false,
}: ToolRailProps) {
  // Subscribes the rail to locale changes so tool names and headings re-resolve.
  const paired = usePaired(narrow)
  const rows = paired ? PAIR_GRID : undefined
  const section = paired ? { ...PAIR_GRID, ...BOTH_COLUMNS } : undefined
  const { t, i18n } = useLingui()
  // …and to keymap changes, so every tool's shortcut chip stays true.
  useKeymap()
  // Fallback chip text when the host gives no palette shortcut label.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- keyboard shortcut label, not copy
  const fallbackKbd = 'Ctrl K'
  return (
    <div
      role="complementary"
      aria-label={t`Tool rail`}
      style={{
        width: `${paired ? RAIL_PAIR_WIDTH : narrow ? RAIL_NARROW_WIDTH : RAIL_WIDE_WIDTH}px`,
        flexShrink: 0,
        background: 'var(--surface-panel)',
        // The rail is the first flex child, so it sits at the inline start:
        // left in English, right in Arabic. Its hairline border is on the
        // viewport side, which is the inline end in both.
        borderInlineEnd: '1px solid var(--border-hairline)',
        display: 'flex',
        flexDirection: 'column',
        gap: '3px',
        padding: 'var(--space-5) var(--space-4)',
        overflowY: 'auto',
        ...(paired ? { display: 'grid', gridTemplateColumns: '1fr 1fr', alignContent: 'start', alignItems: 'center' } : {}),
      }}
    >
      {onToggleNarrow !== undefined && <RailWidthToggle narrow={narrow} onToggle={onToggleNarrow} paired={paired} />}
      {onOpenPalette !== undefined &&
        (narrow ? (
          <RailSearchButton onOpen={onOpenPalette} kbd={paletteKbd ?? fallbackKbd} paired={paired} />
        ) : (
          <RailSearchField onOpen={onOpenPalette} kbd={paletteKbd ?? fallbackKbd} />
        ))}
      <div role="radiogroup" aria-label={t`Tools`} style={{ display: 'flex', flexDirection: 'column', gap: '3px', ...(paired ? BOTH_COLUMNS : {}) }}>
        {RAIL_GROUPS.map((group) => (
          <div key={group} style={rows}>
            <GroupHeading label={i18n._(TOOL_GROUP_LABELS[group])} narrow={narrow} paired={paired} />
            {(paired ? RAIL_PAIRS[group] : toolsInGroup(group)).map((tool) => (
              <ToolRow
                key={tool.name}
                name={tool.name}
                active={activeTool === tool.name}
                narrow={narrow}
                onSelect={() => onSelectTool(tool.name)}
              />
            ))}
            {group === 'Draw' && onDrawText !== undefined && <TextRow narrow={narrow} off={drawTextOff} onRun={onDrawText} />}
          </div>
        ))}
      </div>
      {extraGroups?.map((group) => (
        <div key={group.key} style={section}>
          <GroupHeading label={group.label} narrow={narrow} paired={paired} />
          {group.items.map((item) => (
            <ExtraRow key={item.id} item={item} narrow={narrow} onRun={(id) => onRunExtra?.(id)} />
          ))}
        </div>
      ))}
      {onOpenLibrary !== undefined && (
        <div style={section}>
          <GroupHeading label={t`Library`} narrow={narrow} paired={paired} />
          <LibraryRow active={libraryOpen} narrow={narrow} onSelect={onOpenLibrary} mark={libraryMark} />
        </div>
      )}
    </div>
  )
}
