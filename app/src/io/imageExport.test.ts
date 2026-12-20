import { describe, it, expect } from 'vitest'
import { imagePixelSize, safeFilePart, sceneImageNames, siblingPath, storeZip } from './imageExport'
import { exportChoiceFrom, exportPanelFormats, EXPORT_FORMATS } from './savePanel'
import { unpremultiply } from '../viewport/printPass'

describe('imagePixelSize', () => {
  const vp = { width: 1200, height: 800 }
  it('scales the viewport by the factor', () => {
    expect(imagePixelSize(vp, '1x', 16384)).toEqual({ width: 1200, height: 800 })
    expect(imagePixelSize(vp, '2x', 16384)).toEqual({ width: 2400, height: 1600 })
    expect(imagePixelSize(vp, '4x', 16384)).toEqual({ width: 4800, height: 3200 })
  })
  it('a fixed width keeps the viewport aspect', () => {
    expect(imagePixelSize(vp, 'w1920', 16384)).toEqual({ width: 1920, height: 1280 })
    expect(imagePixelSize(vp, 'w3840', 16384)).toEqual({ width: 3840, height: 2560 })
  })
  it('over the GPU limit, the whole picture scales down, aspect kept', () => {
    const s = imagePixelSize(vp, '4x', 4096)
    expect(s.width).toBe(4096)
    expect(s.height).toBe(Math.round(3200 * (4096 / 4800)))
    const tall = imagePixelSize({ width: 500, height: 2000 }, '4x', 4096)
    expect(tall.height).toBe(4096)
    expect(tall.width).toBe(1024)
  })
  it('never returns a zero side', () => {
    expect(imagePixelSize({ width: 0, height: 0 }, '1x', 4096)).toEqual({ width: 1, height: 1 })
  })
})

describe('Scene picture names', () => {
  it('cleans what a file name cannot hold', () => {
    expect(safeFilePart('Front / Left: "A"')).toBe('Front _ Left_ _A_')
    expect(safeFilePart('   ')).toBe('_')
    expect(safeFilePart('..hidden')).toBe('hidden')
  })
  it('names each Scene, numbering duplicates', () => {
    expect(sceneImageNames('Desk', ['Top', 'Front', 'top'], 'png')).toEqual(['Desk-Top.png', 'Desk-Front.png', 'Desk-top (2).png'])
  })
  it('puts a sibling next to the picked file, on either separator', () => {
    expect(siblingPath('/Users/me/out/Desk.png', 'Desk-Top.png')).toBe('/Users/me/out/Desk-Top.png')
    expect(siblingPath('C:\\out\\Desk.png', 'Desk-Top.png')).toBe('C:\\out\\Desk-Top.png')
    expect(siblingPath('Desk.png', 'Desk-Top.png')).toBe('Desk-Top.png')
  })
})

describe('storeZip', () => {
  it('writes local headers, a central directory and the end record', () => {
    const a = new Uint8Array([1, 2, 3])
    const b = new TextEncoder().encode('hello')
    const zip = storeZip([{ name: 'a.png', bytes: a }, { name: 'ä.png', bytes: b }])
    const v = new DataView(zip.buffer)
    expect(v.getUint32(0, true)).toBe(0x04034b50)
    const end = zip.length - 22
    expect(v.getUint32(end, true)).toBe(0x06054b50)
    expect(v.getUint16(end + 10, true)).toBe(2)
    const centralAt = v.getUint32(end + 16, true)
    expect(v.getUint32(centralAt, true)).toBe(0x02014b50)
    // CRC-32 of "hello" is 0x3610a686.
    const secondLocal = 30 + 'a.png'.length + a.length
    expect(v.getUint32(secondLocal + 14, true)).toBe(0x3610a686)
    // The stored bytes follow the header unchanged.
    const nameLen = v.getUint16(secondLocal + 26, true)
    expect(Array.from(zip.slice(secondLocal + 30 + nameLen, secondLocal + 30 + nameLen + 5))).toEqual(Array.from(b))
  })
})

describe('image formats in the export panel', () => {
  it('offers PNG and JPEG with their options', () => {
    expect(EXPORT_FORMATS.map((f) => f.format)).toEqual(expect.arrayContaining(['png', 'jpeg']))
    const panel = exportPanelFormats('mm')
    const png = panel.find((f) => f.id === 'png')
    const jpeg = panel.find((f) => f.id === 'jpeg')
    expect(png?.options?.map((o) => o.id)).toEqual(['size', 'style', 'transparent', 'scenes'])
    expect(jpeg?.options?.map((o) => o.id)).toEqual(['size', 'style', 'scenes'])
    expect(jpeg?.extension).toBe('jpg')
  })
  it('reads the answer back', () => {
    const choice = exportChoiceFrom({ path: '/x/a.png', format: 'png', options: { size: '4x', style: 'lineart', transparent: true, scenes: true } }, 'mm')
    expect(choice?.image).toEqual({ size: '4x', style: 'lineart', transparent: true, quality: 0.92, allScenes: true })
    const jpeg = exportChoiceFrom({ path: '/x/a.jpg', format: 'jpeg', options: { size: 'bogus', transparent: true } }, 'mm')
    expect(jpeg?.image?.size).toBe('2x')
    expect(jpeg?.image?.transparent).toBe(false)
  })
})

describe('unpremultiply', () => {
  it('restores straight alpha on edge pixels and leaves solid ones', () => {
    const px = new Uint8Array([100, 50, 0, 128, 10, 20, 30, 255, 0, 0, 0, 0])
    unpremultiply(px)
    expect(Array.from(px.slice(0, 4))).toEqual([199, 100, 0, 128])
    expect(Array.from(px.slice(4))).toEqual([10, 20, 30, 255, 0, 0, 0, 0])
  })
})
