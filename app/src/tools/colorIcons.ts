/**
 * colorIcons — the icons of the tool rail and the display bar in three
 * colors: a line, a light surface and an accent, taken from the theme
 * (`--icon-line`, `--icon-surface`, `--icon-accent` in tokens.css).
 * Settings ▸ View picks between them and the one-color Material Symbols
 * (`toolIcons.ts`), which cursors, the palette and the dock always use.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- path data and ids */
import type { ToolName } from './toolIcons'

/** What a path is: a `face` with its outline, a `surface`, a `line`, a
 *  `hidden` line, a `shade`, an accent line (`mark`), an accent `fill` or a
 *  dashed accent line (`axis`). */
type Part = 'face' | 'surface' | 'line' | 'hidden' | 'shade' | 'mark' | 'fill' | 'axis'

const LOOK: Record<Part, string> = {
  face: 'fill="var(--icon-surface)" stroke="var(--icon-line)" fill-rule="evenodd"',
  surface: 'fill="var(--icon-surface)"',
  line: 'stroke="var(--icon-line)"',
  hidden: 'stroke="var(--icon-line)" stroke-dasharray="2.2 2.4"',
  shade: 'fill="var(--icon-line)" fill-opacity=".45"',
  mark: 'stroke="var(--icon-accent)" stroke-width="2"',
  fill: 'fill="var(--icon-accent)"',
  axis: 'stroke="var(--icon-accent)" stroke-dasharray="3 2.6"',
}

const draw = (...parts: [Part, string][]): string =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
  parts.map(([part, d]) => `<path d="${d}" ${LOOK[part]}/>`).join('') +
  '</svg>'

const dot = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`

const SECTION = draw(['face', 'M4 8l9-4.5v13L4 21z'], ['mark', 'M11 12h10M17.8 8.8L21 12l-3.2 3.2'])

export const TOOL_COLOR_ICON: Record<ToolName, string> = {
  'Select': draw(['mark', 'M14 4h6v6'], ['face', 'M5 3.5v14.8l3.9-3.5 2.6 5.7 2.7-1.2-2.5-5.6 5.1-.5z']),
  'Rectangle': draw(['face', 'M4 6.5h16v11H4z'], ['fill', dot(4, 17.5, 2.3) + dot(20, 6.5, 2.3)]),
  'Circle': draw(['face', dot(12, 12, 8.7)], ['mark', 'M12 12h8.7'], ['fill', dot(12, 12, 2)]),
  'Polygon': draw(['face', 'M7.5 4.2h9L21 12l-4.5 7.8h-9L3 12z'], ['mark', 'M12 12h9'], ['fill', dot(12, 12, 2)]),
  'Arc': draw(['surface', 'M4 17.5C5 3 19 3 20 17.5z'], ['line', 'M4 17.5C5 3 19 3 20 17.5'], ['hidden', 'M6.5 17.5h11'], ['fill', dot(4, 17.5, 2.3) + dot(20, 17.5, 2.3)]),
  'Line': draw(['face', 'M14.5 3.5l5 5L8.5 19.5l-5.5 1 1-5.5z'], ['line', 'M11.8 6.2l5 5'], ['mark', 'M13 20.5h8']),
  'Push/Pull': draw(['face', 'M3.5 14v3.6l8.5 3.9 8.5-3.9V14L12 17.5z'], ['face', 'M3.5 14L12 10.5l8.5 3.5-8.5 3.5z'], ['mark', 'M12 13.8V3M8.6 6.2L12 2.8l3.4 3.4']),
  'Follow Me': draw(['mark', 'M6.5 14v-1.5a6 6 0 0 1 6-6h8M17.2 3.2l3.4 3.3-3.4 3.3'], ['face', 'M2.8 14h7.4v7H2.8z']),
  'Loft': draw(['surface', 'M3.5 17.5L8 6h8l4.5 11.5z'], ['face', 'M3.5 17.5a8.5 3 0 1 0 17 0a8.5 3 0 1 0-17 0'], ['line', 'M3.5 17.5L7.6 6M20.5 17.5L16.4 6'], ['mark', 'M7.6 5.5a4.4 1.9 0 1 0 8.8 0a4.4 1.9 0 1 0-8.8 0']),
  'Revolve': draw(['face', 'M12 5h5c0 4-2.3 5-2.3 7.2s3.3 3 3.3 6.8h-6z'], ['line', 'M12 5H7c0 4 2.3 5 2.3 7.2S6 15.2 6 19h6'], ['mark', 'M12 2.5v19']),
  'Deform': draw(['face', 'M3 9.5c4-5 6 2.5 9 .5s5-6 9-2v7c-4-4-6 0-9 2s-5-5.5-9-.5z'], ['mark', 'M7 3.8h9.5M14.3 1.7l2.3 2.1-2.3 2.1M17 20.2H7.5M9.7 18.1l-2.3 2.1 2.3 2.1']),
  'Offset': draw(['face', 'M8.2 8.2h7.6v7.6H8.2z'], ['mark', 'M3.5 3.5h17v17h-17z']),
  'Fillet': draw(['face', 'M4 20v-8a8 8 0 0 1 8-8h8v16z'], ['hidden', 'M4 8V4h4'], ['mark', 'M4 12a8 8 0 0 1 8-8']),
  'Array along Path': draw(['mark', 'M4 18.5C7 4 17 20 20 5.5'], ['face', 'M1.8 15.5h5.4v5.4H1.8z'], ['face', 'M9.3 9.3h5.4v5.4H9.3z'], ['face', 'M16.8 3.1h5.4v5.4h-5.4z']),
  'Shell': draw(['face', 'M3.5 6v14.5h17V6h-4.2v10.3H7.7V6z'], ['mark', 'M12 2.8v9.5M9.2 9.7l2.8 2.8 2.8-2.8']),
  'Project': draw(['face', 'M7 14h14.5L17 21H2.5z'], ['mark', 'M8.5 3h7v5h-7z'], ['hidden', 'M8.5 10.5V17M15.5 10.5V17']),
  'Eraser': draw(['surface', 'M13.5 4l7 7-8.5 8.5H8.5l-5-5z'], ['fill', 'M8 9.5l7 7-3 3H8.5l-5-5z'], ['line', 'M13.5 4l7 7-8.5 8.5H8.5l-5-5zM8 9.5l7 7M15 20.5h6']),
  'Paint': draw(['surface', 'M11 4l8 8-7 7a2 2 0 0 1-2.8 0L4 13.8A2 2 0 0 1 4 11z'], ['fill', 'M3.5 12.2H19l-7 6.8a2 2 0 0 1-2.8 0L4 13.8z'], ['line', 'M8.5 1.8L11 4l8 8-7 7a2 2 0 0 1-2.8 0L4 13.8A2 2 0 0 1 4 11l7-7'], ['fill', 'M20.5 14.5c1.5 2.2 2 3.2 2 4.2a2 2 0 0 1-4 0c0-1 .5-2 2-4.2z']),
  'Eyedropper': draw(['face', 'M12.5 7.5l4 4L8 20H4v-4z'], ['fill', 'M14.5 5a3 3 0 0 1 4.5 4.5l-2.2 2.2-4.5-4.5z'], ['line', 'M10.8 5.8l7.4 7.4M14.5 5a3 3 0 0 1 4.5 4.5']),
  'Position Texture': draw(['surface', 'M4 4h16v16H4z'], ['fill', 'M4 4h8v8H4zM12 12h8v8h-8z'], ['line', 'M4 4h16v16H4z']),
  'Move': draw(['face', 'M8.8 8.8h6.4v6.4H8.8z'], ['mark', 'M12 6.5V2.3M9.7 4.5L12 2.2l2.3 2.3M12 17.5v4.2M9.7 19.5l2.3 2.3 2.3-2.3M6.5 12H2.3M4.5 9.7L2.2 12l2.3 2.3M17.5 12h4.2M19.5 9.7l2.3 2.3-2.3 2.3']),
  'Rotate': draw(['face', 'M12 7.5l4.5 4.5-4.5 4.5L7.5 12z'], ['mark', 'M20.3 9A8.8 8.8 0 1 0 20.8 12.5M20.8 3.8V9h-5.2']),
  'Scale': draw(['hidden', 'M4 7.5V4h16v16h-3.5'], ['face', 'M4 11.5h8.5V20H4z'], ['mark', 'M12.5 11.5L17 7M12.8 6.5h4.7v4.7']),
  'Flip': draw(['face', 'M8.8 5.5v13H2.5z'], ['line', 'M15.2 5.5v13h6.3z'], ['axis', 'M12 2.5v19']),
  'Tape Measure': draw(['face', 'M3.5 4.5H12a5.5 5.5 0 0 1 5.5 5.5v8.5h-14z'], ['line', dot(10.3, 11.5, 3)], ['mark', 'M12 18.5h9.5v2.7M17.5 18.5v1.5']),
  'Dimension': draw(['face', 'M4 14.5h16v6H4z'], ['line', 'M4 11.5v-8M20 11.5v-8'], ['mark', 'M5 7.5h14M7.5 5L5 7.5 7.5 10M16.5 5L19 7.5 16.5 10']),
  'Protractor': draw(['face', 'M2.5 18a9.5 9.5 0 0 1 19 0z'], ['line', 'M12 8.5v2M5.3 11.3l1.4 1.4'], ['mark', 'M12 18l6.5-8.5'], ['fill', dot(12, 18, 2)]),
  'Slice': draw(['face', 'M3.5 6h7.8L8 19H3.5z'], ['face', 'M15.7 6h4.8v13h-8.1z'], ['mark', 'M14.5 2.5l-5 19']),
  'Section Plane': SECTION,
  'Edit Vertex': draw(['face', 'M5 19.5L4 9l9-4 7 12z'], ['line', dot(5, 19.5, 1.4)], ['mark', 'M16.5 5h5M19.5 3l2 2-2 2'], ['fill', dot(13, 5, 2.8)]),
  'Drawing Axes': draw(['surface', 'M9 8.5h6.5V15H9z'], ['line', 'M9 15V3M6.8 5.2L9 3l2.2 2.2M9 15l-5.5 5.5M3.5 17.3v3.2h3.2'], ['mark', 'M9 15h12M18.5 12.5L21 15l-2.5 2.5']),
  'Text': draw(['mark', 'M4 20l5-6.5'], ['face', 'M8 3.5h13.5v10H8z'], ['line', 'M11.2 7h7M11.2 10.2h4.5'], ['fill', dot(3.8, 20.2, 2)]),
  'Orbit': draw(['face', dot(12, 12, 5.3)], ['mark', 'M17.5 7.3c3.2 1 4.8 2.7 4.2 4.5-.9 2.8-6.7 4.2-12.2 3.3C4.5 14.2 1.5 11.8 2.4 9.5c.4-1 1.5-1.7 3-2.2M5.2 4.2l.6 3.1-3 1']),
  'Pan': draw(['face', 'M7.5 12.5V6.7a1.5 1.5 0 0 1 3 0V11 4.3a1.5 1.5 0 0 1 3 0V11 5.3a1.5 1.5 0 0 1 3 0V12 8.3a1.5 1.5 0 0 1 3 0V15a6.3 6.3 0 0 1-6.3 6.3c-2.6 0-4.2-1-5.5-3L4 14.5a1.5 1.5 0 0 1 2.3-1.9z'], ['mark', 'M10.3 17.5h6']),
  'Zoom': draw(['mark', 'M15.3 15.3L21 21'], ['face', dot(10.3, 10.3, 7)], ['line', 'M10.3 7.5v5.6M7.5 10.3h5.6']),
  'Zoom Window': draw(['line', 'M2.8 7V2.8H7M17 2.8h4.2V7M2.8 17v4.2H7'], ['mark', 'M15.2 15.2L21 21'], ['face', dot(11.5, 11.5, 5.3)]),
  'Position Camera': draw(['face', 'M12 21.8c5-5.2 7.3-8.4 7.3-11.7a7.3 7.3 0 1 0-14.6 0c0 3.3 2.3 6.5 7.3 11.7z'], ['fill', dot(12, 7.5, 2.1) + 'M8 13.7a4 3.3 0 0 1 8 0z']),
  'Look Around': draw(['face', 'M2 10.5c4.5-7 15.5-7 20 0-4.5 7-15.5 7-20 0z'], ['fill', dot(12, 10.5, 3)], ['mark', 'M6.5 20h11M8.5 18l-2 2 2 2M15.5 18l2 2-2 2']),
  'Walk': draw(['face', 'M6.2 2.8c2.4-.8 4 1.2 3.8 4.2-.1 1.9-.8 3-.9 4.7H5.4C5 9 3.2 3.8 6.2 2.8z'], ['fill', 'M5.4 13.7h3.8c.2 2.9-.6 4.3-1.9 4.3s-2.2-1.5-1.9-4.3z'], ['face', 'M17.8 6.3c-2.4-.8-4 1.2-3.8 4.2.1 1.9.8 3 .9 4.7h3.7c.4-2.7 2.2-7.9-.8-8.9z'], ['fill', 'M18.6 17.2h-3.8c-.2 2.9.6 4.3 1.9 4.3s2.2-1.5 1.9-4.3z']),
}

/** Draw ▸ 3D Text…, a command among the tools. */
export const TEXT_COLOR_ICON = draw(['fill', 'M13 4.5l3.2-1.5L22 17.5 18.5 19z'], ['face', 'M2.5 19L8 4.5h5L18.5 19h-4.3l-1-3H7.8l-1 3zM9 12.6h3L10.5 8z'])

/** The display bar's buttons, by command. */
export const DISPLAY_COLOR_ICON: Record<string, string> = {
  'display-shaded': draw(['face', 'M12 2.8l8 4.5-8 4.5-8-4.5z'], ['face', 'M4 7.3v9.2l8 4.7v-9.4z'], ['fill', 'M20 7.3v9.2l-8 4.7v-9.4z'], ['line', 'M20 7.3v9.2l-8 4.7v-9.4z']),
  'toggle-xray': draw(['surface', 'M3.5 8.5l5-5h12v12l-5 5h-12z'], ['axis', 'M8.5 3.5v12h12M8.5 15.5l-5 5'], ['line', 'M3.5 8.5h12v12h-12zM3.5 8.5l5-5h12v12l-5 5M15.5 8.5l5-5']),
  'toggle-wireframe': draw(['line', 'M8.5 3.5h12v12h-12zM3.5 8.5l5-5M15.5 8.5l5-5M15.5 20.5l5-5M3.5 20.5l5-5'], ['mark', 'M3.5 8.5h12v12h-12z']),
  'toggle-ambient-occlusion': draw(['face', 'M3.5 3.5H12v10l-8.5 7z'], ['face', 'M20.5 3.5H12v10l8.5 7z'], ['shade', 'M12 3.5l3 0v12.5l-3-2.5-3 2.5V3.5z'], ['mark', 'M12 3.5v10l-8.5 7M12 13.5l8.5 7']),
  'toggle-shadows': draw(['shade', 'M7 18.5L1.8 22h9.7l5-3.5z'], ['face', 'M7 9h9.5v9.5H7z'], ['fill', dot(19, 5, 2.7)], ['line', 'M14.7 5h-.2M19 9.5v.2M16 2l-.1-.1M22 8l.1.1']),
  'toggle-clay': draw(['face', 'M12 2.8c4.8 5.5 7 8.6 7 11.7a7 7 0 0 1-14 0c0-3.1 2.2-6.2 7-11.7z'], ['mark', 'M3.5 4.5l17 16']),
  'toggle-clay-transparent': draw(['face', 'M4 3.5h16v17H4z'], ['line', 'M12 3.5v17M4 12h16'], ['mark', 'M6.7 9.3l2.6-2.6M14.7 17.8l2.6-2.6']),
  'toggle-axes': draw(['line', 'M12 21.5v-19M9.8 4.7L12 2.5l2.2 2.2M4 7.5l16 9'], ['mark', 'M4 16.5l16-9M17.2 7l3 .4-1 2.9'], ['face', dot(12, 12, 2.3)]),
  'toggle-part-axes': draw(['face', 'M9 3.5h11.5V15H9z'], ['mark', 'M4 20.5V9M1.9 11L4 8.8 6.1 11M4 20.5h12M13.8 18.4l2.2 2.1-2.2 2.1']),
  'toggle-grid': draw(['surface', 'M3.5 3.5h17v17h-17z'], ['fill', 'M9.2 9.2h5.6v5.6H9.2z'], ['line', 'M3.5 3.5h17v17h-17zM9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17']),
  'toggle-guides': draw(['face', 'M10.5 10.5h10v10h-10z'], ['axis', 'M2.5 6.5h19M6.5 2.5v19']),
  'toggle-tangent-edges': draw(['face', 'M4 20.5V11a7.5 7.5 0 0 1 7.5-7.5h9v17z'], ['axis', 'M11.5 20.5V11h9']),
  'toggle-section-planes': SECTION,
}

export const PARALLEL_COLOR_ICON = draw(['face', 'M4 4h16v16H4z'], ['mark', 'M12 4v16M4 12h16'])
export const PERSPECTIVE_COLOR_ICON = draw(['face', 'M8 4.5h8l5.5 15h-19z'], ['mark', 'M12 4.5v15M5.6 11h12.8'])
