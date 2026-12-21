import type { CSSProperties } from 'react'

/** Every mark defines the same gradient under this one id, so whichever
 *  definition the page resolves draws the same tile, and the markup stays
 *  the same from one render to the next. */
const GRADIENT = 'hefty-tile'

/** The Hefty mark: the folded "H" on its terracotta tile, inlined from
 *  `brand/hefty.svg` (CC BY 4.0, see brand/README.md). The tile keeps its
 *  brand colors on every theme: it is brand chrome, not a themed accent. */
export function HeftyMark({
  size = 24,
  x,
  y,
  className,
  style,
}: {
  size?: number
  /** Position, when the mark is nested inside another SVG. */
  x?: number
  y?: number
  className?: string
  style?: CSSProperties
}) {
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 128 128"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <defs>
        <linearGradient id={GRADIENT} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#DC9071" />
          <stop offset=".52" stopColor="#C56740" />
          <stop offset="1" stopColor="#AF4D29" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="126" height="126" rx="27" fill={`url(#${GRADIENT})`} />
      <g transform="translate(-1 -2)">
        <path d="M22 30 40 36.5V57L65 66V40L83 46.5V108L65 101.5V83L40 74V94L22 87.5Z" fill="#FFF9EF" />
        <path d="M83 46.5 106 31V92.5L83 108Z" fill="#F3BD91" />
        <path d="M40 36.5 54 27V47.5L40 57Z" fill="#F3BD91" />
      </g>
    </svg>
  )
}

/** The Hefty lockup: the mark beside the "Hefty" wordmark. The wordmark is
 *  `currentColor`, so the caller themes it; the mark keeps its brand colors. */
export function HeftyLockup({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 400 140" aria-hidden="true" focusable="false">
      <HeftyMark x={6} y={6} size={128} />
      <text
        x={156}
        y={98}
        fill="currentColor"
        fontFamily="var(--font-family-ui), system-ui, sans-serif"
        fontSize={78}
        fontWeight={800}
        letterSpacing={-1}
      >
        {/* oxlint-disable-next-line lingui/no-unlocalized-strings -- the product name is not translated */}
        {'Hefty'}
      </text>
    </svg>
  )
}
