/* oxlint-disable lingui/no-unlocalized-strings -- test fixtures */
/**
 * The Materials palette's edit pane: a swatch's colour (or the Colorize tint
 * of a textured one), its image, and its tile size, each one undo step
 * through `set_material_color` / `set_material_texture` /
 * `clear_material_texture`; the ⚙ row button that opens it; and the
 * "From Library…" entry.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../io/libraryStore', () => ({ libraryStore: () => ({ available: () => true }) }))

import { MaterialPalette, imageFormatOf } from './MaterialPalette'
import { MATERIAL_SENTINEL } from '../tools/PaintTool'
import type { Scene as WasmScene } from '../wasm/loader'

interface Look {
  name: string
  rgb: [number, number, number]
  texture?: { w: number; h: number; bytes: Uint8Array }
}

function makeScene(looks: Record<string, Look>) {
  const info = (id: bigint) => {
    const look = looks[id.toString()]
    if (look === undefined) return undefined
    return {
      name: () => look.name,
      r: () => look.rgb[0],
      g: () => look.rgb[1],
      b: () => look.rgb[2],
      a: () => 255,
      has_texture: () => look.texture !== undefined,
      world_w: () => look.texture?.w ?? 1,
      world_h: () => look.texture?.h ?? 1,
      has_pbr: () => false,
      metallic: () => 0,
      roughness: () => 1,
      look_rev: () => 0,
    }
  }
  return {
    material_ids: () => new BigUint64Array(Object.keys(looks).map(BigInt)),
    material_info: info,
    material_texture_bytes: (id: bigint) => looks[id.toString()]?.texture?.bytes,
    set_material_alpha: vi.fn(),
    set_material_pbr: vi.fn(),
    set_material_color: vi.fn(),
    set_material_texture: vi.fn(),
    clear_material_texture: vi.fn(),
  }
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])

function renderPalette(scene: ReturnType<typeof makeScene>, over: Partial<Parameters<typeof MaterialPalette>[0]> = {}) {
  const props = {
    scene: scene as unknown as WasmScene,
    docRev: 0,
    currentMaterialId: 7n,
    onSelectMaterial: vi.fn(),
    onMaterialCreated: vi.fn(),
    onDocumentChanged: vi.fn(),
    onAlphaCommitted: vi.fn(),
    onLookChanged: vi.fn(),
    onFocusMaterial: vi.fn(),
    ...over,
  }
  render(<MaterialPalette {...props} />)
  return props
}
const openPane = () => fireEvent.click(screen.getByRole('button', { name: /^Edit — / }))

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

describe('imageFormatOf', () => {
  it('reads JPEG from its first bytes and takes anything else as PNG', () => {
    expect(imageFormatOf(JPEG)).toBe(1)
    expect(imageFormatOf(PNG)).toBe(0)
    expect(imageFormatOf(new Uint8Array())).toBe(0)
  })
})

describe('the edit pane', () => {
  it('is not offered for the Default swatch, nor without onLookChanged', () => {
    const scene = makeScene({ '7': { name: 'Red', rgb: [200, 0, 0] } })
    renderPalette(scene, { currentMaterialId: MATERIAL_SENTINEL })
    expect(screen.queryByRole('button', { name: /^Edit — / })).toBeNull()
    cleanup()
    renderPalette(scene, { onLookChanged: undefined })
    expect(screen.queryByRole('button', { name: /^Edit — / })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit material Red' })).toBeNull()
  })

  it('commits a colour when the picker closes, once, and tells the viewport', () => {
    const scene = makeScene({ '7': { name: 'Red', rgb: [200, 0, 0] } })
    const props = renderPalette(scene)
    openPane()
    const well = screen.getByLabelText('Color for Red') as HTMLInputElement
    expect(well.value).toBe('#c80000')
    fireEvent.input(well, { target: { value: '#00ff00' } })
    expect(scene.set_material_color).not.toHaveBeenCalled()
    fireEvent.change(well, { target: { value: '#00ff00' } })
    expect(scene.set_material_color).toHaveBeenCalledTimes(1)
    expect(scene.set_material_color).toHaveBeenCalledWith(7n, 0, 255, 0)
    expect(props.onLookChanged).toHaveBeenCalledTimes(1)
  })

  it('a colour material can take a first image at the typed tile size', async () => {
    const scene = makeScene({ '7': { name: 'Red', rgb: [200, 0, 0] } })
    renderPalette(scene)
    openPane()
    fireEvent.change(screen.getByLabelText('Tile width'), { target: { value: '600mm' } })
    fireEvent.change(screen.getByLabelText('Tile height'), { target: { value: '0.3' } })
    const file = new File(['x'], 'tile.jpg', { type: 'image/jpeg' })
    file.arrayBuffer = async () => JPEG.slice().buffer
    fireEvent.change(screen.getByLabelText('Add image'), { target: { files: [file] } })
    await waitFor(() => expect(scene.set_material_texture).toHaveBeenCalledTimes(1))
    const [id, bytes, format, w, h] = scene.set_material_texture.mock.calls[0]
    expect([id, Array.from(bytes as Uint8Array), format]).toEqual([7n, Array.from(JPEG), 1])
    expect(w).toBeCloseTo(0.6)
    expect(h).toBeCloseTo(0.3)
  })

  describe('for a textured material', () => {
    const wood = (rgb: [number, number, number] = [255, 255, 255]): Record<string, Look> => ({
      '7': { name: 'Wood', rgb, texture: { w: 2, h: 1, bytes: PNG } },
    })

    it('hides the tint until Colorize is on, and turning it off sends white', () => {
      const scene = makeScene(wood())
      renderPalette(scene)
      openPane()
      const colorize = screen.getByRole('checkbox', { name: 'Colorize' })
      expect(colorize).not.toBeChecked()
      expect(screen.queryByLabelText('Tint for Wood')).toBeNull()
      fireEvent.click(colorize)
      expect(screen.getByLabelText('Tint for Wood')).toBeInTheDocument()
      expect(scene.set_material_color).not.toHaveBeenCalled()
      cleanup()

      const tinted = makeScene(wood([120, 60, 30]))
      renderPalette(tinted)
      openPane()
      const on = screen.getByRole('checkbox', { name: 'Colorize' })
      expect(on).toBeChecked()
      fireEvent.click(on)
      expect(tinted.set_material_color).toHaveBeenCalledWith(7n, 255, 255, 255)
    })

    it('resizes the tile with its own image, keeping proportions by default', () => {
      const scene = makeScene(wood())
      renderPalette(scene)
      openPane()
      const width = screen.getByLabelText('Tile width') as HTMLInputElement
      const height = screen.getByLabelText('Tile height') as HTMLInputElement
      expect([width.value, height.value]).toEqual(['2', '1'])
      fireEvent.change(width, { target: { value: '4' } })
      expect(height.value).toBe('2')
      fireEvent.keyDown(width, { key: 'Enter' })
      expect(scene.set_material_texture).toHaveBeenCalledTimes(1)
      const [id, bytes, format, w, h] = scene.set_material_texture.mock.calls[0]
      expect([id, Array.from(bytes as Uint8Array), format, w, h]).toEqual([7n, Array.from(PNG), 0, 4, 2])
    })

    it('turns a tile side that is not a length red and never sends it', () => {
      const scene = makeScene(wood())
      renderPalette(scene)
      openPane()
      const width = screen.getByLabelText('Tile width')
      for (const bad of ['0', '-1', 'abc']) {
        fireEvent.change(width, { target: { value: bad } })
        expect(width).toHaveAttribute('aria-invalid', 'true')
        expect(screen.getByText('A tile side must be a length above zero.')).toBeInTheDocument()
        fireEvent.keyDown(width, { key: 'Enter' })
        fireEvent.blur(width)
      }
      expect(scene.set_material_texture).not.toHaveBeenCalled()
    })

    it('replaces the image at the same tile size, and removes it', async () => {
      const scene = makeScene(wood())
      const props = renderPalette(scene)
      openPane()
      const file = new File(['x'], 'new.jpg', { type: 'image/jpeg' })
      file.arrayBuffer = async () => JPEG.slice().buffer
      fireEvent.change(screen.getByLabelText('Replace image'), { target: { files: [file] } })
      await waitFor(() => expect(scene.set_material_texture).toHaveBeenCalledTimes(1))
      expect(scene.set_material_texture.mock.calls[0].slice(2)).toEqual([1, 2, 1])
      fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
      expect(scene.clear_material_texture).toHaveBeenCalledWith(7n)
      expect(props.onLookChanged).toHaveBeenCalledTimes(2)
    })

    it('shows a kernel refusal under the pane and does not refresh', () => {
      const scene = makeScene(wood())
      scene.clear_material_texture.mockImplementation(() => {
        throw new Error('UnknownMaterial: no such material')
      })
      const props = renderPalette(scene)
      openPane()
      fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
      expect(props.onLookChanged).not.toHaveBeenCalled()
      expect(document.querySelector('[data-material-edit-pane]')?.textContent).toMatch(/material/i)
    })
  })
})

describe('from the list', () => {
  it('the ⚙ button makes the material current without the Paint tool and opens its pane', () => {
    const scene = makeScene({ '7': { name: 'Red', rgb: [200, 0, 0] }, '8': { name: 'Blue', rgb: [0, 0, 200] } })
    const props = renderPalette(scene)
    fireEvent.click(screen.getByRole('button', { name: 'Edit material Blue' }))
    expect(props.onFocusMaterial).toHaveBeenCalledWith(8n)
    expect(props.onSelectMaterial).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /^Edit — / })).toHaveAttribute('aria-expanded', 'true')
  })

  it('"From Library…" opens the Library on its Materials row', () => {
    const onOpenLibraryMaterials = vi.fn()
    renderPalette(makeScene({}), { currentMaterialId: MATERIAL_SENTINEL, onOpenLibraryMaterials })
    fireEvent.click(screen.getByRole('button', { name: 'From Library…' }))
    expect(onOpenLibraryMaterials).toHaveBeenCalledTimes(1)
  })
})
