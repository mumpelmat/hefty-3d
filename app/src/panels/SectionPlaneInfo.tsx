/**
 * Object Info for one selected section plane
 * (docs/dev/design/section-planes.md): its name, which can be edited, its
 * id, and whether it cuts. The panel only reports what is typed or ticked;
 * the app writes it to the kernel, one undo step each, and shows the
 * kernel's planes again.
 */
import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { isComposingKey } from '../input/keyboard'
import type { SectionPlaneEntryJson } from '../scenes/scenesModel'

const PANEL_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '10px' }
const LABEL_STYLE: React.CSSProperties = {
  fontSize: '10px',
  color: 'var(--text-faint, #888)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  marginBottom: '2px',
}
const VALUE_STYLE: React.CSSProperties = {
  fontSize: '12px',
  color: 'var(--text-secondary, #ccc)',
  fontFamily: 'var(--font-family-ui)',
}
const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--surface-input, #1e1e1e)',
  border: '1px solid var(--border-strong, #444)',
  borderRadius: '3px',
  color: 'var(--text-primary, #eee)',
  fontFamily: 'var(--font-family-ui)',
  fontSize: '12px',
  padding: '3px 6px',
  outline: 'none',
}

interface Props {
  plane: SectionPlaneEntryJson
  /** A busy document: the fields read only, and say why. */
  busyReason?: string
  /** Rename the plane; an empty name gets "Section Plane N" back. */
  onRename: (id: number, name: string) => void
  /** Turn the plane's cut on or off. */
  onSetActive: (id: number, active: boolean) => void
}

export function SectionPlaneInfo({ plane, busyReason, onRename, onSetActive }: Props) {
  const { t } = useLingui()
  const busy = busyReason !== undefined
  const [name, setName] = useState(plane.name)
  // Another plane, or a rename landing (an undo included), resets the field.
  useEffect(() => setName(plane.name), [plane.id, plane.name])

  const commit = (): void => {
    if (busy) {
      setName(plane.name)
      return
    }
    const trimmed = name.trim()
    if (trimmed === plane.name) return
    onRename(plane.id, trimmed)
  }

  return (
    <div style={PANEL_STYLE} data-testid="section-plane-info">
      <div>
        <div style={LABEL_STYLE}><Trans>Name</Trans></div>
        <input
          style={INPUT_STYLE}
          value={name}
          readOnly={busy}
          title={busyReason}
          aria-label={t`Section plane name`}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (isComposingKey(e)) return
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setName(plane.name)
              e.currentTarget.blur()
            }
          }}
        />
      </div>
      <div>
        <div style={LABEL_STYLE}><Trans>Type</Trans></div>
        <div style={VALUE_STYLE}><Trans>Section plane</Trans></div>
      </div>
      <div>
        <div style={LABEL_STYLE}><Trans>ID</Trans></div>
        <div style={VALUE_STYLE} data-testid="section-plane-id">{plane.id}</div>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={plane.active}
          disabled={busy}
          title={busyReason}
          onChange={(e) => onSetActive(plane.id, e.target.checked)}
        />
        <span style={{ ...LABEL_STYLE, marginBottom: 0 }}><Trans>Active</Trans></span>
      </label>
    </div>
  )
}
