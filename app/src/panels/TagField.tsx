/**
 * TagField — the one field that puts a tag on the selection (Object Info):
 * pick a tag the model already has from the list, or type a new one. The
 * list opens on focus or with the arrow, narrows as you type, and lies in
 * the panel's flow, so the scrolling tray never cuts it off.
 *
 * Enter adds the row the arrow keys stand on, else the text as typed; a
 * click adds a row at once. Leaving the field with text in it adds that
 * text, as the panel's other fields commit on blur. Escape only closes and
 * clears: it must not also leave the group being edited.
 */

import { useId, useMemo, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import expandMoreSvg from '@material-symbols/svg-400/outlined/keyboard_arrow_down.svg?raw'
import { InlineIcon } from './InlineIcon'
import { isComposingKey } from '../input/keyboard'

export interface TagFieldProps {
  /** The field's name for a screen reader, and its tooltip. */
  label: string
  /** The model's tags, `/`-joined; read when the list opens. */
  options: () => string[]
  /** Tags the selection already carries, left out of the list. */
  taken: readonly string[]
  /** Adds the tag path `text`; the caller splits it. */
  onAdd(text: string): void
  disabled?: boolean
  /** Why it is disabled. */
  reason?: string
}

const ROW_STYLE: React.CSSProperties = {
  padding: '3px 6px',
  cursor: 'pointer',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}

export function TagField({ label, options, taken, onAdd, disabled = false, reason }: TagFieldProps) {
  const { t } = useLingui()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  /** The tags offered while the list is open, or null while it is closed. */
  const [known, setKnown] = useState<string[] | null>(null)
  const [active, setActive] = useState(-1)

  const rows = useMemo(() => {
    if (known === null) return []
    const want = text.trim().toLocaleLowerCase()
    return known.filter((p) => !taken.includes(p) && p.toLocaleLowerCase().includes(want))
  }, [known, text, taken])
  const isOpen = known !== null && rows.length > 0

  const open = () => {
    if (known === null) setKnown(options())
  }
  const close = () => {
    setKnown(null)
    setActive(-1)
  }
  const add = (value: string) => {
    setText('')
    close()
    if (value.trim() !== '') onAdd(value)
  }

  return (
    <div style={{ marginTop: '4px' }}>
      <div style={{ position: 'relative' }}>
        <input
          ref={inputRef}
          role="combobox"
          aria-label={label}
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={isOpen && active >= 0 ? `${listId}-${active}` : undefined}
          title={reason ?? label}
          disabled={disabled}
          value={text}
          spellCheck={false}
          autoComplete="off"
          placeholder={t({ comment: 'Placeholder of the field that adds a tag: pick one from the list or type a new one', message: 'Choose or type a tag' })}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            background: 'var(--surface-input, #1e1e1e)',
            border: '1px solid var(--border-strong, #444)',
            borderRadius: '3px',
            color: 'var(--text-primary, #eee)',
            fontFamily: 'var(--font-family-ui)',
            fontSize: '12px',
            padding: '3px 6px',
            paddingInlineEnd: '24px',
            outline: 'none',
          }}
          onFocus={open}
          onClick={open}
          onChange={(e) => {
            setText(e.target.value)
            setActive(-1)
            open()
          }}
          onKeyDown={(e) => {
            if (isComposingKey(e)) return
            if (e.key === 'Enter') {
              add(isOpen && active >= 0 ? rows[active] : text)
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              setText('')
              close()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!isOpen) {
                open()
                return
              }
              const step = e.key === 'ArrowDown' ? 1 : -1
              setActive((i) => (i < 0 && step < 0 ? rows.length - 1 : (i + step + rows.length) % rows.length))
            }
          }}
          onBlur={() => add(text)}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={t`Show tags`}
          title={reason ?? t`Show tags`}
          disabled={disabled}
          // The field keeps the focus, so the press never commits its text.
          onMouseDown={(e) => {
            e.preventDefault()
            if (known !== null) {
              close()
              return
            }
            inputRef.current?.focus()
            open()
          }}
          style={{
            position: 'absolute',
            insetInlineEnd: '2px',
            top: 0,
            bottom: 0,
            width: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            background: 'none',
            padding: 0,
            color: 'var(--text-muted, #999)',
            cursor: disabled ? 'default' : 'pointer',
          }}
        >
          <InlineIcon svg={expandMoreSvg} size={16} />
        </button>
      </div>
      {isOpen && (
        <div
          id={listId}
          role="listbox"
          aria-label={t`Tags`}
          style={{
            marginTop: '2px',
            maxHeight: '140px',
            overflowY: 'auto',
            border: '1px solid var(--border-strong, #444)',
            borderRadius: '3px',
            background: 'var(--surface-overlay)',
            color: 'var(--text-primary, #eee)',
            fontFamily: 'var(--font-family-ui)',
            fontSize: '12px',
          }}
        >
          {rows.map((path, i) => (
            <div
              key={path}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              title={path}
              style={{ ...ROW_STYLE, background: i === active ? 'var(--accent-tint-18)' : undefined }}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                add(path)
              }}
            >
              {path.split('/').join(' / ')}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
