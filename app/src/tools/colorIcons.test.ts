// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DISPLAY_COLOR_ICON, PARALLEL_COLOR_ICON, PERSPECTIVE_COLOR_ICON, TEXT_COLOR_ICON, TOOL_COLOR_ICON } from './colorIcons'
import { TOOL_ICON_SVG } from './toolIcons'

const all = { ...TOOL_COLOR_ICON, ...DISPLAY_COLOR_ICON, TEXT_COLOR_ICON, PARALLEL_COLOR_ICON, PERSPECTIVE_COLOR_ICON }

describe('three-color icons', () => {
  it('has one for every tool', () => {
    expect(Object.keys(TOOL_COLOR_ICON).sort()).toEqual(Object.keys(TOOL_ICON_SVG).sort())
  })

  it('draws each in the accent color and with colors of the theme only', () => {
    for (const [name, svg] of Object.entries(all)) {
      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
      expect(parsed.querySelector('parsererror'), name).toBeNull()
      expect(svg, name).toContain('var(--icon-accent)')
      const paints = [...svg.matchAll(/(?:fill|stroke)="([^"]*)"/g)].map((m) => m[1]).filter((p) => p !== 'none')
      for (const p of paints) expect(p, name).toMatch(/^var\(--icon-(line|surface|accent)\)$/)
    }
  })

  it('draws no two alike', () => {
    const svgs = Object.entries(all).filter(([name]) => name !== 'toggle-section-planes').map(([, svg]) => svg)
    expect(new Set(svgs).size).toBe(svgs.length)
  })
})
