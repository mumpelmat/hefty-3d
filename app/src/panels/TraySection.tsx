import { useEffect, useId, useRef, useState } from 'react'
import arrowDropDownSvg from '@material-symbols/svg-400/outlined/arrow_drop_down.svg?raw'
import arrowRightSvg from '@material-symbols/svg-400/outlined/arrow_right.svg?raw'
import { useLingui } from '@lingui/react/macro'
import { InlineIcon } from './InlineIcon'
import { QuickTips, tipProps } from './QuickTips'

/** Until resized, a section is as tall as its content, and the sections that
 * want more than there is share what the others leave; chosen heights survive
 * collapse. The tray scrolls when the minimum/chosen heights no longer fit. */
const MIN_HEIGHT = 100
// A generous ceiling keeps resize controls in a finite, accessible range.
const MAX_HEIGHT = 10_000
const KEYBOARD_STEP = 20
const BODY_PADDING_BOTTOM = 9
/** The expand/collapse caret's icon size; the triangle in it is 11 px. */
const CARET_PX = 26
export interface TraySectionProps {
  title: string
  collapsed: boolean
  onToggle: () => void
  children: React.ReactNode
  /** Extra control rendered at the header's trailing edge, alongside the
   *  title/chevron toggle button rather than inside it (a nested `<button>`
   *  would be invalid HTML and would also fire `onToggle` on every click) —
   *  Scenes' header ⊕ Add Scene icon button (SPEC.md §1) is the first
   *  consumer. Omitted for every other section, so their header markup and
   *  behavior stay unchanged. */
  headerRight?: React.ReactNode
  /** The content fills whatever height it gets (the assistant's chat), so it
   *  has no height of its own to stop at. */
  fill?: boolean
  /** Content that comes and goes with the selection (Object Info): room for
   *  this much is kept from the start, and height once needed is kept too, so
   *  a click never moves the sections below from under the pointer. */
  reserve?: number
}

export function TraySection({ title, collapsed, onToggle, children, headerRight, fill = false, reserve }: TraySectionProps) {
  const { t } = useLingui()
  const sectionRef = useRef<HTMLDivElement>(null)
  const stopDrag = useRef<(() => void) | null>(null)
  const [height, setHeight] = useState<number | null>(null)
  const bodyId = useId()
  const contentRef = useRef<HTMLDivElement>(null)
  /** The height that shows the whole content without scrolling, or null
   *  while it is not known. */
  const [fullHeight, setFullHeight] = useState<number | null>(null)
  const [automaticHeight, setAutomaticHeight] = useState(MIN_HEIGHT)

  useEffect(() => {
    const section = sectionRef.current
    if (collapsed || height !== null || !section) return
    const measure = () => setAutomaticHeight(Math.max(MIN_HEIGHT, section.getBoundingClientRect().height))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(section)
    return () => observer.disconnect()
  }, [collapsed, height])

  useEffect(() => {
    const content = contentRef.current
    const section = sectionRef.current
    if (collapsed || fill || content === null || section === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      // Everything around the content: header, body padding, drag handle.
      const body = content.parentElement!
      // Exact heights: `offsetHeight` rounds, and a section half a pixel
      // short of its content scrolls.
      const heightOf = (el: HTMLElement) => el.getBoundingClientRect().height
      const around = heightOf(section) - heightOf(body) + BODY_PADDING_BOTTOM
      const full = Math.ceil(around + heightOf(content))
      setFullHeight((before) => (reserve === undefined ? full : Math.max(full, before ?? 0, reserve)))
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [collapsed, fill, reserve])

  useEffect(() => () => stopDrag.current?.(), [collapsed])

  const resize = (next: number) => setHeight(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, next)))

  return (
    <div
      ref={sectionRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        borderBottom: '1px solid var(--border-hairline)',
        boxSizing: 'border-box',
        minHeight: collapsed ? 0 : height === null && fullHeight !== null ? Math.min(MIN_HEIGHT, fullHeight) : MIN_HEIGHT,
        maxHeight: collapsed || height !== null || fullHeight === null ? undefined : fullHeight,
        height: collapsed || height === null ? undefined : height,
        flex: collapsed || height !== null ? '0 0 auto' : '1 1 0px',
      }}
    >
      <QuickTips>
      <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flex: '1 1 auto',
            minWidth: 0,
            padding: '7px 13px',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            fontFamily: 'var(--font-family-mono)',
            fontSize: 'var(--font-size-panel-header, 11px)',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            color: 'var(--text-secondary)',
          }}
        >
          <span>{title}</span>
          {/* Expand/collapse caret points along the reading direction, so it
              mirrors with the row (index.css `.hew-flip-icon`). It is drawn
              larger than the box it sits in, which leaves the header's height
              as it was: a taller header would squeeze the sections' content on
              a small screen. */}
          <span
            aria-hidden="true"
            {...tipProps(collapsed ? t`Open this section` : t`Close this section`)}
            className="hew-flip-icon"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '11px', height: '11px', flexShrink: 0, color: 'var(--text-section)' }}
          >
            <InlineIcon svg={collapsed ? arrowRightSvg : arrowDropDownSvg} size={CARET_PX} />
          </span>
        </button>
        {headerRight !== undefined && (
          <span style={{ flexShrink: 0, paddingInlineEnd: '11px' }}>{headerRight}</span>
        )}
      </div>
      {!collapsed && (
        // `data-tray-section-body` lets App find this body to settle focus
        // inside it before a menu or shortcut collapses the section — see
        // App.tsx's blurFocusWithin.
        // The scrollbar's room is kept while there is no scrollbar: the
        // section's height follows its content, and content that rewraps as
        // the scrollbar comes and goes would switch between the two forever.
        <div id={bodyId} data-tray-section-body={title} style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', scrollbarGutter: fill ? undefined : 'stable', padding: `0 13px ${BODY_PADDING_BOTTOM}px` }}>
          {fill ? children : <div ref={contentRef}>{children}</div>}
        </div>
      )}
      </QuickTips>
      {!collapsed && (
        <div
          role="separator"
          tabIndex={0}
          aria-label={title}
          aria-orientation="horizontal"
          aria-controls={bodyId}
          aria-valuemin={MIN_HEIGHT}
          aria-valuemax={MAX_HEIGHT}
          aria-valuenow={height ?? automaticHeight}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            event.stopPropagation()
            const current = height ?? sectionRef.current!.getBoundingClientRect().height
            resize(current + (event.key === 'ArrowDown' ? KEYBOARD_STEP : -KEYBOARD_STEP))
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            stopDrag.current?.()
            const handle = event.currentTarget
            const pointerId = event.pointerId
            const startY = event.clientY
            const startHeight = sectionRef.current!.getBoundingClientRect().height
            const onMove = (move: PointerEvent) => {
              if (move.pointerId === pointerId) resize(startHeight + move.clientY - startY)
            }
            const endDrag = (end: PointerEvent) => {
              if (end.pointerId === pointerId) cleanup()
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', endDrag)
              window.removeEventListener('pointercancel', endDrag)
              handle.removeEventListener('lostpointercapture', endDrag)
              window.removeEventListener('blur', cleanup)
              stopDrag.current = null
              try { handle.releasePointerCapture(pointerId) } catch { /* capture already lost */ }
            }
            stopDrag.current = cleanup
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', endDrag)
            window.addEventListener('pointercancel', endDrag)
            handle.addEventListener('lostpointercapture', endDrag)
            window.addEventListener('blur', cleanup)
            try { handle.setPointerCapture(pointerId) } catch { /* window listeners also cover capture failure */ }
          }}
          style={{
            height: 5,
            flexShrink: 0,
            cursor: 'row-resize',
            touchAction: 'none',
            userSelect: 'none',
            background: 'var(--border-hairline)',
          }}
        />
      )}
    </div>
  )
}
