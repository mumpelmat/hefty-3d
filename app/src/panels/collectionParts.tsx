/**
 * What the Materials and Styles sections share: a sparse overview on top
 * with a "+" beside its search, and below it, set apart on its own surface,
 * the editor of the one entry that is chosen.
 */
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { useLingui } from '@lingui/react/macro'
import addSvg from '@material-symbols/svg-400/outlined/add.svg?raw'
import { isComposingKey } from '../input/keyboard'
import { InlineIcon } from './InlineIcon'
import { tipProps } from './QuickTips'

/** An icon that acts, named for a screen reader and by its tooltip. */
export function IconButton({ icon, label, tip, busyReason, onClick, ...rest }: {
  icon: string
  label: string
  /** What the tooltip says when that is more than the label. */
  tip?: string
  busyReason?: string
  onClick: () => void
  'aria-haspopup'?: 'menu'
  'aria-expanded'?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={busyReason !== undefined}
      {...tipProps(tip ?? label, busyReason)}
      onClick={onClick}
      {...rest}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', flexShrink: 0, padding: 0,
        background: 'none', color: 'var(--text-secondary)', border: '1px solid transparent', borderRadius: 'var(--radius-control)', cursor: 'pointer',
        opacity: busyReason !== undefined ? 0.4 : 1,
      }}
    >
      <InlineIcon svg={icon} size={17} />
    </button>
  )
}

export interface AddChoice {
  label: string
  run: () => void
}

/** The "+" of an overview. One choice runs at once, several open a menu. */
export function AddButton({ label, busyReason, choices }: { label: string; busyReason?: string; choices: AddChoice[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const outside = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])
  const close = (): void => {
    setOpen(false)
    root.current?.querySelector('button')?.focus()
  }
  return (
    <div
      ref={root}
      style={{ position: 'relative', flexShrink: 0 }}
      onKeyDown={(e) => {
        if (!open || isComposingKey(e)) return
        const items = [...root.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        const at = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape') close()
        else if (e.key === 'ArrowDown') items[(at + 1) % items.length]?.focus()
        else if (e.key === 'ArrowUp') items[(at + items.length - 1) % items.length]?.focus()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <IconButton
        icon={addSvg}
        label={label}
        busyReason={busyReason}
        onClick={() => (choices.length === 1 ? choices[0].run() : setOpen((v) => !v))}
        {...(choices.length > 1 ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': open } : {})}
      />
      {open && (
        <div
          role="menu"
          aria-label={label}
          style={{
            position: 'absolute', insetInlineEnd: 0, top: '26px', zIndex: 30, minWidth: '150px', padding: '4px', display: 'flex', flexDirection: 'column',
            background: 'var(--surface-window)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-control)', boxShadow: 'var(--shadow-window)',
          }}
        >
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close()
                c.run()
              }}
              style={{
                padding: '5px 8px', textAlign: 'start', background: 'none', border: 'none', borderRadius: 'var(--radius-kbd)', cursor: 'pointer',
                color: 'var(--text-primary)', fontFamily: 'var(--font-family-ui)', fontSize: '12px', whiteSpace: 'nowrap',
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** The editor of the chosen entry, set apart from the overview above it. */
export function EditSection({ name, actions, children, innerRef }: {
  /** The entry's name field, or its name. */
  name: ReactNode
  actions?: ReactNode
  children?: ReactNode
  innerRef?: Ref<HTMLElement>
}) {
  const { t } = useLingui()
  return (
    <section
      ref={innerRef}
      aria-label={t`Edit`}
      data-edit-section
      style={{
        display: 'flex', flexDirection: 'column', gap: '7px', marginTop: '6px', padding: '9px', minWidth: 0,
        background: 'var(--surface-hover)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-panel-item)',
      }}
    >
      <div style={{ fontFamily: 'var(--font-family-ui)', fontSize: '10px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t`Edit`}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '2px', minWidth: 0 }}>
        <div style={{ flex: 1, minWidth: 0 }}>{name}</div>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** The name of the chosen entry: Enter or leaving the field keeps what was
 *  typed, Escape does not. */
export function NameField({ label, value, readOnly, error, onCommit, focusKey, focusedKey }: {
  label: string
  value: string
  readOnly?: boolean
  error?: string | null
  /** False keeps the text for another try. */
  onCommit: (name: string) => boolean
  /** Counts the wishes to type a name here (a new entry); `focusedKey` holds
   *  the last one granted, so that choosing another entry grants none. */
  focusKey: number
  focusedKey: { current: number }
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [typed, show] = useState<string | null>(null)
  // Read by the blur that Enter and Escape bring about, in the same event.
  const text = useRef<string | null>(null)
  const setTyped = (next: string | null): void => {
    text.current = next
    show(next)
  }
  useEffect(() => {
    if (focusKey === focusedKey.current) return
    focusedKey.current = focusKey
    ref.current?.focus()
    ref.current?.select()
  }, [focusKey, focusedKey])
  const commit = (): void => {
    if (text.current === null) return
    const next = text.current.trim()
    if (next === '' || next === value || onCommit(next)) setTyped(null)
  }
  return (
    <>
      <input
        ref={ref}
        type="text"
        aria-label={label}
        aria-invalid={error != null ? 'true' : undefined}
        value={typed ?? value}
        readOnly={readOnly}
        spellCheck={false}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (isComposingKey(e)) return
          if (e.key === 'Escape') {
            e.stopPropagation()
            setTyped(null)
          } else if (e.key === 'Enter') commit()
          else return
          // A name that was refused stays, to be put right.
          if (text.current === null) e.currentTarget.blur()
        }}
        style={{
          width: '100%', boxSizing: 'border-box', padding: '4px 7px', background: 'var(--surface-input)', color: 'var(--text-primary)',
          border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-kbd)', fontFamily: 'var(--font-family-ui)', fontSize: '12px',
        }}
      />
      {error != null && <div role="alert" style={{ marginTop: '3px', fontSize: '10px', color: 'var(--scene-delete-text)' }}>{error}</div>}
    </>
  )
}
