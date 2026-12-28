/**
 * MaterialDeleteDialog — asks before a material that the model wears is
 * deleted. What wore it goes back to unpainted, or takes another material of
 * the palette when "Replace it with" is checked.
 */

import { useId, useState } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { ConfirmDialog } from './ConfirmDialog'

interface MaterialDeleteDialogProps {
  name: string
  /** How many faces wear it. */
  usage: number
  /** The other materials of the palette. */
  others: readonly { id: bigint; name: string }[]
  /** Why it cannot be deleted at all: said here, before the click. */
  blocked: string | null
  busyReason?: string
  /** `replacement` is null to leave what wore it unpainted. */
  onConfirm: (replacement: bigint | null) => void
  onCancel: () => void
}

export function MaterialDeleteDialog({ name, usage, others, blocked, busyReason, onConfirm, onCancel }: MaterialDeleteDialogProps) {
  const { t } = useLingui()
  const selectId = useId()
  const [replace, setReplace] = useState(false)
  const [chosen, setChosen] = useState(others[0]?.id.toString() ?? '')
  const replacement = replace ? (others.find((o) => o.id.toString() === chosen) ?? null) : null
  return (
    <ConfirmDialog
      heading={t`Delete material?`}
      body={
        <>
          <div>{t`"${name}" is used on ${plural(usage, { one: '# face', other: '# faces' })}.`}</div>
          {blocked !== null ? (
            <div role="alert" style={{ marginTop: '10px', color: 'var(--scene-delete-text)' }}>{blocked}</div>
          ) : (
            <>
              {others.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} style={{ margin: 0 }} />
                    <Trans>Replace it with</Trans>
                  </label>
                  <select
                    id={selectId}
                    aria-label={t`Material to use instead`}
                    value={chosen}
                    onChange={(e) => {
                      setChosen(e.target.value)
                      setReplace(true)
                    }}
                    style={{
                      flex: '1 1 140px', minWidth: 0, padding: '4px 6px', background: 'var(--surface-input)', color: 'var(--text-primary)',
                      border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-control, 4px)', fontFamily: 'inherit', fontSize: '13px',
                    }}
                  >
                    {others.map((o) => <option key={o.id.toString()} value={o.id.toString()}>{o.name}</option>)}
                  </select>
                </div>
              )}
              {replacement === null && (
                <div style={{ marginTop: '10px' }}><Trans>What wears it goes back to the default material.</Trans></div>
              )}
            </>
          )}
        </>
      }
      confirmLabel={replacement === null ? t`Delete` : t`Replace and Delete`}
      danger
      disabledReason={busyReason ?? blocked ?? undefined}
      onConfirm={() => onConfirm(replacement?.id ?? null)}
      onCancel={onCancel}
    />
  )
}
