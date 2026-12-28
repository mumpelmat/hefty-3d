/**
 * ImportSizeDialog — how large a file will be, before it comes in.
 *
 * STL records no unit at all (unlike COLLADA, glTF and SketchUp), so there the
 * choice is mandatory rather than a silently assumed default; the last answer
 * is remembered for the session (`settings/stlImportUnit.ts`). Any other file
 * comes with its own size preselected, and the other units stand below it for
 * a file whose numbers were meant in another one. Every row shows the size it
 * would give, so the right one is the one that looks right.
 *
 * Styling follows the StlExportDialog / RecoveryDialog / ImportReportDialog
 * family — theme tokens with the same dark fallbacks the rest of the token
 * consumers carry. Escape cancels and leaves the document untouched.
 */

import { i18n } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import { useCallback, useEffect, useState } from 'react'
import { IMPORT_UNIT_OPTIONS, STL_UNIT_OPTIONS, getLastStlImportUnit, type ImportUnitOption } from '../settings/stlImportUnit'
import { isComposingKey } from '../input/keyboard'
import { sizeText } from '../import/fileSize'
import type { V3 } from '../viewport/geoHelpers'

interface ImportSizeDialogProps {
  /** Display name of the file being imported. */
  fileName: string
  /** The file's own unit in meters, when it records one; its `size` is then
   *  in meters. Without it (STL) `size` is in the file's own numbers. */
  fileUnit?: number
  /** Whether the file names that unit (COLLADA, glTF), so its row can. */
  unitNamed?: boolean
  /** The extent along x, y and z; null when it could not be read. */
  size?: V3 | null
  /** Proceed with meters per file unit, or, for a file with its own unit,
   *  the factor its size is multiplied by. `value` is null for "as in the
   *  file". */
  onChoose: (scale: number, value: ImportUnitOption['value'] | null) => void
  /** Abort the import (also triggered by Escape). */
  onCancel: () => void
}

const OVERLAY_STYLE: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'var(--backdrop-dim, rgba(0,0,0,0.6))',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 2000,
}

const DIALOG_STYLE: React.CSSProperties = {
  background: 'var(--surface-overlay, #2a2a2a)',
  border: '1px solid var(--border-strong, #4a4a4a)',
  borderRadius: 'var(--radius-control, 6px)',
  boxShadow: 'var(--shadow-palette, 0 8px 32px rgba(0,0,0,0.6))',
  padding: '20px 24px',
  minWidth: '340px',
  maxWidth: '480px',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)',
  color: 'var(--text-secondary, #ddd)',
}

const HEADING_STYLE: React.CSSProperties = {
  fontSize: '15px',
  fontWeight: 600,
  color: 'var(--text-primary, #eee)',
  marginBottom: '12px',
}

const BODY_STYLE: React.CSSProperties = {
  fontSize: 'var(--font-size-body, 13px)',
  color: 'var(--text-tertiary, #ccc)',
  marginBottom: '16px',
  lineHeight: '1.5',
}

const OPTIONS_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  marginBottom: '20px',
}

const OPTION_LABEL_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '6px 8px',
  borderRadius: 'var(--radius-control, 4px)',
  fontSize: 'var(--font-size-body, 13px)',
  color: 'var(--text-primary, #eee)',
  cursor: 'pointer',
}

const BUTTON_ROW_STYLE: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '10px',
}

const CANCEL_BUTTON_STYLE: React.CSSProperties = {
  padding: '6px 20px',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, transparent)',
  borderRadius: 'var(--radius-control, 4px)',
  fontSize: 'var(--font-size-menu-item, 13px)',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)',
  cursor: 'pointer',
}

const IMPORT_BUTTON_STYLE: React.CSSProperties = {
  padding: '6px 20px',
  background: 'var(--accent-base, #3a5e9e)',
  color: 'var(--accent-text-strong, #fff)',
  border: 'none',
  borderRadius: 'var(--radius-control, 4px)',
  fontSize: 'var(--font-size-menu-item, 13px)',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)',
  cursor: 'pointer',
}

/** A row's size, at the right edge. */
const SIZE_STYLE: React.CSSProperties = {
  marginInlineStart: 'auto',
  paddingInlineStart: '24px',
  fontVariantNumeric: 'tabular-nums',
  color: 'var(--text-tertiary, #ccc)',
  whiteSpace: 'nowrap',
}

export function ImportSizeDialog({ fileName, fileUnit, unitNamed = false, size = null, onChoose, onCancel }: ImportSizeDialogProps) {
  const { t } = useLingui()
  const isStl = fileUnit === undefined
  const [selected, setSelected] = useState<ImportUnitOption['value'] | null>(isStl ? getLastStlImportUnit() : null)
  const named = IMPORT_UNIT_OPTIONS.find((o) => unitNamed && fileUnit !== undefined && Math.abs(o.unitScale / fileUnit - 1) < 1e-6)
  const unitName = named === undefined ? '' : i18n._(named.label)
  const rows: { value: ImportUnitOption['value'] | null; scale: number; label: string }[] = isStl
    ? STL_UNIT_OPTIONS.map((o) => {
        const unitLabel = i18n._(o.label)
        return { value: o.value, scale: o.unitScale, label: o.value === 'mm' ? t`${unitLabel} (default)` : unitLabel }
      })
    : [
        { value: null, scale: 1, label: named === undefined ? t`As in the file` : t`As in the file (${unitName})` },
        ...IMPORT_UNIT_OPTIONS.filter((o) => Math.abs(o.unitScale / fileUnit - 1) >= 1e-6).map((o) => ({
          value: o.value,
          scale: o.unitScale / fileUnit,
          label: i18n._(o.label),
        })),
      ]

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (isComposingKey(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    },
    [onCancel],
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  const commit = () => {
    const row = rows.find((r) => r.value === selected) ?? rows[0]
    onChoose(row.scale, row.value)
  }

  return (
    <div style={OVERLAY_STYLE} onClick={onCancel}>
      <div
        style={DIALOG_STYLE}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isStl ? t`STL import units` : t`Import size`}
      >
        <div style={HEADING_STYLE}>
          <Trans>Import &ldquo;{fileName}&rdquo;</Trans>
        </div>
        <div style={BODY_STYLE}>
          {isStl ? (
            <Trans>STL files don&rsquo;t record their units. Import as:</Trans>
          ) : (
            <Trans>Check the size. If it is wrong, choose the unit the file was drawn in.</Trans>
          )}
        </div>
        <div style={OPTIONS_STYLE} role="radiogroup" aria-label={t`Units`}>
          {rows.map((row) => (
            <label key={row.value ?? 'file'} style={OPTION_LABEL_STYLE}>
              <input
                type="radio"
                name="import-unit"
                value={row.value ?? 'file'}
                checked={selected === row.value}
                onChange={() => setSelected(row.value)}
              />
              {row.label}
              {size !== null && <span style={SIZE_STYLE}>{sizeText([size[0] * row.scale, size[1] * row.scale, size[2] * row.scale])}</span>}
            </label>
          ))}
        </div>
        <div style={BUTTON_ROW_STYLE}>
          <button style={CANCEL_BUTTON_STYLE} onClick={onCancel}>
            <Trans>Cancel</Trans>
          </button>
          <button style={IMPORT_BUTTON_STYLE} onClick={commit} autoFocus>
            <Trans>Import</Trans>
          </button>
        </div>
      </div>
    </div>
  )
}
