/**
 * MatchPictureDialog — line the camera up with a background picture.
 *
 * The person lays two red and two green lines along edges of the picture,
 * sets the origin and one known length. The ground and the three axes are
 * drawn over the picture as the lines say, so a wrong line shows at once.
 * The math is `styles/matchPicture.ts`; `onUse` gets the camera and the
 * lines, to go on from them another time.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { isComposingKey } from '../input/keyboard'
import { formatLength, parseLengthField } from '../settings/units'
import { matchPicture, onRedAxis, startLines, type Line, type PictureLines, type Point } from '../styles/matchPicture'
import type { PictureCamera } from '../styles/styleSettings'

export interface MatchPictureDialogProps {
  picture: Blob
  /** The lines of the last time, or null to start anew. */
  lines: PictureLines | null
  onUse(camera: PictureCamera, lines: PictureLines): void
  onCancel(): void
}

const RED = '#ff4d4d'
const GREEN = '#35d06b'
const BLUE = '#4d9bff'
const H = 1000
// oxlint-disable-next-line lingui/no-unlocalized-strings -- SVG path commands
const [MOVE, DRAW] = ['M', 'L']

type Handle = { of: 'red' | 'green'; line: 0 | 1; end: 0 | 1 } | { of: 'origin' } | { of: 'end' }
const sameHandle = (a: Handle | null, b: Handle): boolean => JSON.stringify(a) === JSON.stringify(b)

function handleAt(l: PictureLines, h: Handle): Point {
  return h.of === 'origin' ? l.origin : h.of === 'end' ? l.end : l[h.of][h.line][h.end]
}

/** `l` with a handle at `p`. The end of the length keeps to the red axis,
 *  and goes along when the axis moves. */
function moved(l: PictureLines, h: Handle, p: Point, aspect: number): PictureLines {
  const q: Point = [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))]
  if (h.of === 'end') return { ...l, end: onRedAxis(l, q, aspect) }
  let next: PictureLines
  if (h.of === 'origin') next = { ...l, origin: q, end: [l.end[0] + q[0] - l.origin[0], l.end[1] + q[1] - l.origin[1]] }
  else {
    const lines = l[h.of].map((line, i) => (i === h.line ? (line.map((e, k) => (k === h.end ? q : e)) as Line) : line)) as [Line, Line]
    next = { ...l, [h.of]: lines }
  }
  return { ...next, end: onRedAxis(next, next.end, aspect) }
}

export function MatchPictureDialog({ picture, lines: before, onUse, onCancel }: MatchPictureDialogProps) {
  const { t } = useLingui()
  const [image, setImage] = useState<{ url: string; aspect: number } | null>(null)
  const [lines, setLines] = useState<PictureLines | null>(before)
  const [length, setLength] = useState(() => formatLength(before?.meters ?? 1))
  const [held, setHeld] = useState<Handle | null>(null)
  const svg = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const url = URL.createObjectURL(picture)
    const img = new Image()
    let live = true
    img.onload = () => {
      if (!live) return
      const aspect = img.naturalWidth / img.naturalHeight
      setImage({ url, aspect })
      setLines((l) => l ?? startLines(aspect))
    }
    img.src = url
    return () => {
      live = false
      URL.revokeObjectURL(url)
    }
  }, [picture])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || isComposingKey(e)) return
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  const aspect = image?.aspect ?? 1.5
  const meters = parseLengthField(length)
  const result = useMemo(
    () => (lines === null || meters === null || !(meters > 0) ? null : matchPicture({ ...lines, meters }, aspect)),
    [lines, meters, aspect],
  )
  const wrong = result !== null && !result.ok
  const W = aspect * H
  const px = (p: Point): [number, number] => [p[0] * W, p[1] * H]

  const at = (e: ReactPointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  const drag = (h: Handle) => ({
    onPointerDown: (e: ReactPointerEvent<SVGElement>) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      ;(e.currentTarget as unknown as HTMLElement).focus?.()
      setHeld(h)
    },
    onPointerMove: (e: ReactPointerEvent<SVGElement>) => {
      if (sameHandle(held, h)) setLines((l) => l && moved(l, h, at(e), aspect))
    },
    onPointerUp: () => setHeld(null),
    onPointerCancel: () => setHeld(null),
    onKeyDown: (e: ReactKeyboardEvent) => {
      const step = (e.shiftKey ? 10 : 1) / H
      const by: Record<string, Point> = { ArrowLeft: [-step / aspect, 0], ArrowRight: [step / aspect, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      const d = by[e.key]
      if (d === undefined) return
      e.preventDefault()
      setLines((l) => { if (l === null) return l; const p = handleAt(l, h); return moved(l, h, [p[0] + d[0], p[1] + d[1]], aspect) })
    },
  })

  /** The ground around the origin and the axes, as the lines have it. */
  const ground = useMemo(() => {
    if (result === null || !result.ok || meters === null) return null
    const run = (a: [number, number, number], b: [number, number, number]): string => {
      const out: string[] = []
      let pen = false
      for (let i = 0; i <= 24; i++) {
        const s = i / 24
        const p = result.project([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s])
        if (p === null || Math.abs(p[0]) > 6 || Math.abs(p[1]) > 6) { pen = false; continue }
        out.push(`${pen ? DRAW : MOVE}${(p[0] * W).toFixed(1)} ${(p[1] * H).toFixed(1)}`)
        pen = true
      }
      return out.join('')
    }
    const n = 6
    const grid: string[] = []
    for (let i = -n; i <= n; i++) grid.push(run([i * meters, -n * meters, 0], [i * meters, n * meters, 0]), run([-n * meters, i * meters, 0], [n * meters, i * meters, 0]))
    const reach = 1.6 * meters
    return { grid: grid.join(''), x: run([0, 0, 0], [reach, 0, 0]), y: run([0, 0, 0], [0, reach, 0]), z: run([0, 0, 0], [0, 0, reach]) }
  }, [result, meters, W])

  const color = (c: string): string => (wrong ? '#ff2020' : c)
  const line = (of: 'red' | 'green', i: 0 | 1) => {
    if (lines === null) return null
    const [a, b] = lines[of][i].map(px)
    const c = color(of === 'red' ? RED : GREEN)
    const n = i + 1
    return (
      <g key={`${of}${i}`}>
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="rgba(0,0,0,0.55)" strokeWidth={7} />
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={c} strokeWidth={3.5} strokeDasharray={wrong ? '14 8' : undefined} />
        {[0, 1].map((end) => {
          const h: Handle = { of, line: i, end: end as 0 | 1 }
          const p = end === 0 ? a : b
          return (
            <circle
              key={end} cx={p[0]} cy={p[1]} r={13} fill="rgba(255,255,255,0.25)" stroke={c} strokeWidth={4.5}
              role="button" tabIndex={0} data-match-handle={`${of}-${i}-${end}`}
              aria-label={of === 'red' ? (end === 0 ? t`Red line ${n}, start` : t`Red line ${n}, end`) : end === 0 ? t`Green line ${n}, start` : t`Green line ${n}, end`}
              style={{ cursor: 'grab', touchAction: 'none', outline: 'none' }} {...drag(h)}
            />
          )
        })}
      </g>
    )
  }
  const loupe = held !== null && lines !== null ? handleAt(lines, held) : null

  const fault = result !== null && !result.ok
    ? result.fault === 'line' ? t`Two lines of one color have to lie apart.`
      : result.fault === 'angle' ? t`These lines fit no camera. Red and green go along edges at right angles to each other.`
      : t`The origin has to lie on the ground, below the horizon.`
    : meters === null || !(meters > 0) ? t`Type a length, such as 80 cm.` : null

  return (
    <div style={OVERLAY}>
      <div role="dialog" aria-modal="true" aria-label={t`Line up with the picture`} style={DIALOG}>
        <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary, #eee)' }}><Trans>Line up with the picture</Trans></div>
        <div style={{ display: 'flex', gap: 16, minHeight: 0, flex: 1 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {image !== null && lines !== null && (
              <svg
                ref={svg} viewBox={`0 0 ${W} ${H}`} data-match-picture
                style={{ width: `min(100%, calc((100vh - 170px) * ${aspect}))`, height: 'auto', maxHeight: '100%', display: 'block', borderRadius: 6, userSelect: 'none', overflow: 'hidden' }}
              >
                <image href={image.url} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
                {ground !== null && (
                  <g fill="none" pointerEvents="none">
                    <path d={ground.grid} stroke="rgba(255,255,255,0.55)" strokeWidth={1.5} />
                    <path d={ground.x} stroke={RED} strokeWidth={5} opacity={0.9} />
                    <path d={ground.y} stroke={GREEN} strokeWidth={5} opacity={0.9} />
                    <path d={ground.z} stroke={BLUE} strokeWidth={5} opacity={0.9} />
                  </g>
                )}
                {line('red', 0)}{line('red', 1)}{line('green', 0)}{line('green', 1)}
                <line x1={px(lines.origin)[0]} y1={px(lines.origin)[1]} x2={px(lines.end)[0]} y2={px(lines.end)[1]} stroke="#fff" strokeWidth={3} strokeDasharray="4 7" pointerEvents="none" />
                <circle
                  cx={px(lines.end)[0]} cy={px(lines.end)[1]} r={12} fill="#fff" stroke={color(RED)} strokeWidth={5}
                  role="button" tabIndex={0} data-match-handle="end" aria-label={t`End of the known length`}
                  style={{ cursor: 'grab', touchAction: 'none', outline: 'none' }} {...drag({ of: 'end' })}
                />
                <circle
                  cx={px(lines.origin)[0]} cy={px(lines.origin)[1]} r={14} fill="#fff" stroke="#222" strokeWidth={5}
                  role="button" tabIndex={0} data-match-handle="origin" aria-label={t`Origin of the model`}
                  style={{ cursor: 'grab', touchAction: 'none', outline: 'none' }} {...drag({ of: 'origin' })}
                />
              </svg>
            )}
            {loupe !== null && image !== null && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute', top: 8, [loupe[0] < 0.5 ? 'right' : 'left']: 8, width: 150, height: 150, borderRadius: '50%', border: '2px solid #fff',
                  boxShadow: '0 2px 12px rgba(0,0,0,0.5)', pointerEvents: 'none', backgroundColor: '#000', backgroundImage: `url(${image.url})`, backgroundRepeat: 'no-repeat',
                  backgroundSize: `${2200 * Math.min(1, aspect)}px ${(2200 * Math.min(1, aspect)) / aspect}px`,
                  backgroundPosition: `${75 - loupe[0] * 2200 * Math.min(1, aspect)}px ${75 - (loupe[1] * 2200 * Math.min(1, aspect)) / aspect}px`,
                }}
              >
                <span style={{ position: 'absolute', left: 74, top: 55, width: 2, height: 40, background: 'rgba(255,255,255,0.9)', mixBlendMode: 'difference' }} />
                <span style={{ position: 'absolute', left: 55, top: 74, width: 40, height: 2, background: 'rgba(255,255,255,0.9)', mixBlendMode: 'difference' }} />
              </div>
            )}
          </div>
          <div style={{ width: 230, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5, lineHeight: 1.45, overflowY: 'auto' }}>
            <ol style={{ margin: 0, paddingInlineStart: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <li><Trans>Lay the red lines along two edges that run the same way, and the green ones along two edges at right angles to them. The longer the edges and the farther apart, the better.</Trans></li>
              <li><Trans>Drag the white point to where the model's origin goes.</Trans></li>
              <li><Trans>Drag the point with the red ring to the end of a length you know, and type the length.</Trans></li>
            </ol>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ color: 'var(--text-tertiary, #aaa)' }}><Trans>Known length</Trans></span>
              <input value={length} onChange={(e) => setLength(e.target.value)} aria-invalid={meters === null || !(meters > 0)} style={INPUT} />
            </label>
            {result !== null && result.ok && !result.lens && lines !== null && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: 'var(--text-tertiary, #aaa)' }}><Trans>The lines do not tell the angle of view. Set it so that the grid fits:</Trans></span>
                <input type="range" min={12} max={100} step={1} value={lines.fovDeg} aria-label={t`Angle of view`} onChange={(e) => setLines({ ...lines, fovDeg: Number(e.target.value) })} />
              </label>
            )}
            <div style={{ color: 'var(--text-tertiary, #aaa)' }}><Trans>When the grid lies flat on the ground and blue stands upright, it fits.</Trans></div>
            {fault !== null && <div role="alert" style={{ color: 'var(--scene-delete-text, #e66)' }}>{fault}</div>}
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" style={{ ...BUTTON, marginInlineEnd: 'auto' }} onClick={() => setLines(startLines(aspect))}><Trans>Start again</Trans></button>
          <button type="button" style={BUTTON} onClick={onCancel}><Trans>Cancel</Trans></button>
          <button
            type="button"
            style={{ ...BUTTON, background: 'var(--accent-base, #3a5e9e)', color: 'var(--accent-text-strong, #fff)', border: 'none', opacity: result?.ok === true ? 1 : 0.5 }}
            disabled={result?.ok !== true}
            title={fault ?? undefined}
            onClick={() => { if (result?.ok === true && lines !== null && meters !== null) onUse(result.camera, { ...lines, meters }) }}
          >
            <Trans>Use</Trans>
          </button>
        </div>
      </div>
    </div>
  )
}

const OVERLAY: CSSProperties = { position: 'fixed', inset: 0, background: 'var(--backdrop-dim, rgba(0,0,0,0.6))', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }
const DIALOG: CSSProperties = {
  background: 'var(--surface-overlay, #2a2a2a)', border: '1px solid var(--border-strong, #4a4a4a)', borderRadius: 'var(--radius-control, 6px)', boxShadow: 'var(--shadow-palette)',
  padding: '16px 20px', width: 'min(94vw, 1280px)', maxHeight: '94vh', display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)', color: 'var(--text-secondary, #ddd)',
}
const INPUT: CSSProperties = { background: 'var(--surface-input, #1e1e1e)', color: 'var(--text-primary, #eee)', border: '1px solid var(--border-strong, #555)', borderRadius: 4, padding: '5px 8px', fontSize: 13, fontFamily: 'inherit' }
const BUTTON: CSSProperties = { padding: '6px 18px', background: 'var(--surface-input, #444)', color: 'var(--text-primary, #eee)', border: '1px solid var(--border-strong, transparent)', borderRadius: 'var(--radius-control, 4px)', fontSize: 13, fontFamily: 'inherit', cursor: 'pointer' }
