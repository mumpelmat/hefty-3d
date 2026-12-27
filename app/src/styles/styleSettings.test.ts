import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE, backdropColor, readStyle, styleImages, styleTheme, writeStyle } from './styleSettings'

describe('styleSettings', () => {
  it('fills in what a file leaves out and never fails', () => {
    for (const raw of [undefined, null, 7, 'x', [], {}, { faces: 3, watermarks: 'no', sky: [] }]) {
      expect(readStyle(raw)).toEqual(DEFAULT_STYLE)
    }
  })

  it('holds every value to its range and drops what it cannot read', () => {
    const s = readStyle({
      faces: { mode: 'glitter', shade: 9, saturation: -1, front: 'red', glass: 'yes' },
      edges: { width: 100, outline: -4, stroke: 'chalk', color: '#ABCDEF' },
      background: { bottom: null, picture: { image: '' } },
      watermarks: [{ image: 'a.png', size: 0 }, 5, { image: 'b.png', place: 'moon' }, { image: 'c.png' }],
      section: { width: Number.NaN },
    })
    expect(s.faces).toEqual({ ...DEFAULT_STYLE.faces, shade: 1, saturation: 0 })
    expect(s.edges).toMatchObject({ width: 8, outline: 0, stroke: 'chalk', color: '#abcdef' })
    expect(s.background.picture).toBeNull()
    expect(s.watermarks.map((w) => [w.image, w.size, w.place])).toEqual([
      ['a.png', 0.02, 'bottom-right'],
      ['b.png', 0.2, 'bottom-right'],
    ])
    expect(s.section.width).toBe(DEFAULT_STYLE.section.width)
  })

  it('reads back what it writes, and keeps what a later release added', () => {
    const raw = { faces: { mode: 'axis', sparkle: 3 }, fog: { near: 1 } }
    const s = readStyle(raw)
    s.edges.width = 2
    const out = writeStyle(s, raw)
    expect(readStyle(out)).toEqual(s)
    expect(out).toMatchObject({ fog: { near: 1 }, faces: { mode: 'axis', sparkle: 3 }, edges: { width: 2 } })
    // A picture taken away stays away.
    const withPicture = writeStyle(readStyle({ background: { picture: { image: 'a.png', extra: 1 } } }))
    const without = readStyle(withPicture)
    without.background.picture = null
    expect(readStyle(writeStyle(without, withPicture)).background.picture).toBeNull()
  })

  it('keeps a picture camera only when it is one', () => {
    const camera = { eye: [0, -4, 2], target: [0, 0, 0], up: [0, 0, 1], fovDeg: 40 }
    const read = (c: unknown) => readStyle({ background: { picture: { image: 'a.jpg', camera: c } } }).background.picture?.camera
    // The picture's shape and the free place in it came later.
    expect(read(camera)).toEqual({ ...camera, aspect: 1.5, roll: 0, room: null })
    expect(read({ ...camera, aspect: 1.4, room: [1, 2, 3] })).toEqual({ ...camera, aspect: 1.4, roll: 0, room: [1, 2, 3] })
    expect(read({ ...camera, room: [1, 0, 3] })?.room).toBeNull()
    expect(read({ ...camera, target: [0, -4, 2] })).toBeNull()
    expect(read({ ...camera, up: [0, 0] })).toBeNull()
  })

  it('names the pictures in use once', () => {
    const s = readStyle({
      background: { picture: { image: 'a.jpg' } },
      watermarks: [{ image: 'a.jpg' }, { image: 'b.png' }],
    })
    expect(styleImages(s).sort()).toEqual(['a.jpg', 'b.png'])
  })

  it('reads the view against what is most of it', () => {
    expect(styleTheme(DEFAULT_STYLE)).toBe('light')
    const board = readStyle({ background: { color: '#1f3b2d' } })
    expect(styleTheme(board)).toBe('dark')
    const field = readStyle({ background: { color: '#000000' }, ground: { show: true, color: '#e8eef4' } })
    expect(backdropColor(field)).toBe('#e8eef4')
    expect(styleTheme(field)).toBe('light')
  })
})
