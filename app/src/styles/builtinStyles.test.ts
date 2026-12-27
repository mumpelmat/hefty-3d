import { describe, expect, it } from 'vitest'
import { BUILTIN_STYLES, STYLE_GROUPS, builtinSettings } from './builtinStyles'
import { DEFAULT_STYLE, backdropColor, luminance, type StyleSettings } from './styleSettings'

/** How far apart two colors are to the eye, 1 (same) to 21. */
const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

describe('builtinStyles', () => {
  it('have an id of their own and a group that is shown', () => {
    expect(new Set(BUILTIN_STYLES.map((s) => s.id)).size).toBe(BUILTIN_STYLES.length)
    const groups = STYLE_GROUPS.map((g) => g.id)
    for (const s of BUILTIN_STYLES) expect(groups).toContain(s.group)
  })

  it('state only values the settings take as they are', () => {
    const subset = (patch: object, full: object, at: string): void => {
      for (const [k, v] of Object.entries(patch)) {
        const got = (full as Record<string, unknown>)[k]
        if (typeof v === 'object' && v !== null && !Array.isArray(v)) subset(v, got as object, `${at}.${k}`)
        else expect(got, `${at}.${k}`).toEqual(v)
      }
    }
    for (const s of BUILTIN_STYLES) {
      subset(s.patch, builtinSettings(s), s.id)
      expect(builtinSettings(s), s.id).not.toEqual(DEFAULT_STYLE)
    }
  })

  it('draw lines that show on the view and on faces', () => {
    const lines = (s: StyleSettings): boolean => s.edges.show || s.edges.outline > 0
    for (const b of BUILTIN_STYLES) {
      const s = builtinSettings(b)
      if (!lines(s)) continue
      const line = luminance(s.edges.color)
      // A drawing is nothing but its lines; elsewhere the faces help.
      if (s.faces.mode === 'hidden') expect(contrast(line, luminance(backdropColor(s))), `${b.id} on the view`).toBeGreaterThan(4)
      else if (s.edges.outline > 0) expect(contrast(line, luminance(backdropColor(s))), `${b.id} on the view`).toBeGreaterThan(1.2)
      if (s.faces.mode === 'single') expect(contrast(line, luminance(s.faces.front)), `${b.id} on faces`).toBeGreaterThan(1.5)
    }
  })
})
