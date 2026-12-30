/**
 * QuickTips — tooltips that come up at once. The system's own (`title`) wait
 * a second or more, too long for finding out what an icon does.
 *
 * An element names its text in `data-tip` (`tipProps`), and the nearest
 * `QuickTips` around it draws it. The first one waits a moment, so that a
 * pointer passing by raises nothing; the next follows right away.
 */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const WAIT_MS = 180
/** How long after one tooltip the next needs no wait. */
const FOLLOW_MS = 400

/** The tooltip of a control; while a plugin holds the document its reason
 *  is said the way every other control says it. */
export function tipProps(text: string, busyReason?: string): { title?: string; 'data-tip'?: string } {
  return busyReason === undefined ? { 'data-tip': text } : { title: busyReason }
}

interface Tip { text: string; x: number; top: number; bottom: number; beside?: { left: number; right: number } }

/** `beside`: the tooltips stand next to the content, not under the control,
 *  so that a column of icons stays in sight. */
export function QuickTips({ children, beside = false }: { children: ReactNode; beside?: boolean }) {
  const [tip, setTip] = useState<Tip | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const over = useRef<Element | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const last = useRef(-Infinity)

  const hide = (): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    over.current = null
    setTip((t) => {
      if (t !== null) last.current = performance.now()
      return null
    })
  }
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current)
  }, [])

  const onOver = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return
    const el = (e.target as Element).closest('[data-tip]')
    if (el === over.current) return
    const follows = tip !== null || performance.now() - last.current < FOLLOW_MS
    hide()
    if (el === null) return
    over.current = el
    const show = (): void => {
      const text = el.getAttribute('data-tip')
      if (!el.isConnected || text === null || text === '') return
      const r = el.getBoundingClientRect()
      const side = beside ? content.current?.firstElementChild?.getBoundingClientRect() : undefined
      setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, ...(side === undefined ? {} : { beside: side }) })
    }
    if (follows) show()
    else timer.current = setTimeout(show, WAIT_MS)
  }

  return (
    <div ref={content} style={{ display: 'contents' }} onPointerOver={onOver} onPointerLeave={hide} onPointerDown={hide} onWheel={hide}>
      {children}
      {tip !== null && createPortal(<Bubble {...tip} />, document.body)}
    </div>
  )
}

const EDGE = 6

function Bubble({ text, x, top, bottom, beside }: Tip) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  // Below the control, inside the window; above it where there is no room.
  useEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect()
    if (beside !== undefined) {
      // On the side with the room: the right one, unless the layout is mirrored.
      const right = beside.right + EDGE + width <= window.innerWidth
      setAt({
        left: right ? beside.right + EDGE : Math.max(EDGE, beside.left - width - EDGE),
        top: Math.max(EDGE, Math.min((top + bottom - height) / 2, window.innerHeight - height - EDGE)),
      })
      return
    }
    setAt({
      left: Math.max(EDGE, Math.min(x - width / 2, window.innerWidth - width - EDGE)),
      top: bottom + EDGE + height > window.innerHeight ? top - height - EDGE : bottom + EDGE,
    })
  }, [text, x, top, bottom, beside])
  return (
    <div
      ref={ref}
      role="tooltip"
      style={{
        position: 'fixed',
        left: at?.left ?? 0,
        top: at?.top ?? 0,
        visibility: at === null ? 'hidden' : 'visible',
        zIndex: 10_000,
        maxWidth: 240,
        padding: '3px 8px',
        background: 'var(--surface-overlay)',
        border: '1px solid var(--border-strong)',
        borderRadius: 7,
        boxShadow: 'var(--shadow-chip, none)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-family-ui)',
        fontSize: 11,
        lineHeight: 1.35,
        pointerEvents: 'none',
      }}
    >
      {text}
    </div>
  )
}
