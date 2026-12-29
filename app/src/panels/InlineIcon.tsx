/**
 * Inline Material Symbols icon, shared by the tool rail, the tray toggles,
 * the command palette, and the contextual dock. The source SVGs carry no
 * `fill` attribute and a fixed intrinsic size, so both are spliced onto the
 * root `<svg>` tag here — `fill="currentColor"` lets the host's `color` style
 * (active vs. idle, hover) drive the icon color without a stylesheet.
 * `ownColors` leaves the fill to a drawing with colors of its own.
 */
export function InlineIcon({ svg, size = 16, ownColors = false }: { svg: string; size?: number; ownColors?: boolean }) {
  const sized = svg
    .replace(/\swidth="[^"]*"/, '')
    .replace(/\sheight="[^"]*"/, '')
    .replace('<svg ', `<svg ${ownColors ? '' : 'fill="currentColor" '}width="${size}" height="${size}" `)
  return (
    <span
      aria-hidden="true"
      style={{ width: `${size}px`, height: `${size}px`, display: 'block', overflow: 'hidden', flexShrink: 0 }}
      dangerouslySetInnerHTML={{ __html: sized }}
    />
  )
}
