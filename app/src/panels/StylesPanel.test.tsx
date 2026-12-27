/** The Styles section of the tray over a real `useStyles` and an in-memory
 *  document. Pictures of styles need WebGL and stay out. */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_STYLE } from '../styles/styleSettings'
import type { LibraryStyleRow } from '../styles/libraryStyles'
import { fakeStylesScene } from '../styles/stylesTestKit'
import { useStyles } from '../styles/useStyles'
import { StylesPanel, type StylesPanelProps } from './StylesPanel'

vi.mock('../styles/styleThumbnails', () => ({ styleThumbnail: () => null }))

function Host({ scene, ...props }: { scene: ReturnType<typeof fakeStylesScene> } & Partial<StylesPanelProps>) {
  const styles = useStyles({ scene, docGeneration: 0, docRev: 0, show: () => {}, markDirty: () => {}, onError: (e) => { throw e } })
  return <StylesPanel styles={styles} library={[]} onTakeLibraryStyle={vi.fn()} {...props} />
}
const tile = (name: string) => screen.getByRole('button', { name })
const tab = (name: string) => screen.getByRole('tab', { name })
const edges = (scene: ReturnType<typeof fakeStylesScene>) => scene.list[0].settings.edges as Record<string, unknown>

describe('StylesPanel', () => {
  it('opens on the Library while the model has no style, and a click draws in one', () => {
    const scene = fakeStylesScene()
    render(<Host scene={scene} />)
    expect(tab('Library')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Lines' })).toBeNull()
    fireEvent.click(tile('Pencil'))
    expect(scene.list.map((s) => s.name)).toEqual(['Pencil'])
    expect(tile('Pencil')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(tab('In this model'))
    const group = screen.getByRole('group', { name: 'Styles in this model' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hefty default', 'Pencil'])
    fireEvent.click(tile('Hefty default'))
    expect(scene.active).toBeNull()
  })

  it('searches the presets and the person\'s own styles', () => {
    const own: LibraryStyleRow = { fileName: 'Styles/m.hew', name: 'My pencil', settings: DEFAULT_STYLE, pictures: async () => null, bytes: new Uint8Array() }
    const onTakeLibraryStyle = vi.fn()
    render(<Host scene={fakeStylesScene()} library={[own]} onTakeLibraryStyle={onTakeLibraryStyle} />)
    const search = screen.getByRole('searchbox', { name: 'Find a style' })
    fireEvent.change(search, { target: { value: 'pencil' } })
    expect(document.querySelectorAll('[data-style-tile]')).toHaveLength(3)
    fireEvent.click(tile('My pencil'))
    expect(onTakeLibraryStyle).toHaveBeenCalledWith(own)
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.getByText('No style has that name.')).toBeInTheDocument()
  })

  it('each tab changes its part of the style, and Reset takes the changes back', () => {
    vi.useFakeTimers()
    try {
      const scene = fakeStylesScene()
      render(<Host scene={scene} />)
      fireEvent.click(tile('Pencil'))
      expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
      fireEvent.click(tab('Lines'))
      fireEvent.change(screen.getByRole('slider', { name: 'Width' }), { target: { value: '5' } })
      fireEvent.change(screen.getByRole('combobox', { name: 'Stroke' }), { target: { value: 'chalk' } })
      act(() => void vi.advanceTimersByTime(400))
      expect(edges(scene)).toMatchObject({ width: 5, stroke: 'chalk' })
      fireEvent.click(tab('Sky and ground'))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Show a ground' }))
      expect(screen.getByRole('combobox', { name: 'Surface' })).toBeInTheDocument()
      fireEvent.click(tab('Section'))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Fill cut faces' }))
      act(() => void vi.advanceTimersByTime(400))
      expect((scene.list[0].settings.section as { fill: string }).fill).toMatch(/^#/)
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
      expect(edges(scene)).toMatchObject({ width: 1.7, stroke: 'pencil' })
      expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('sets the axes: on or off with the style, and their colors', () => {
    vi.useFakeTimers()
    try {
      const scene = fakeStylesScene()
      render(<Host scene={scene} />)
      fireEvent.click(tile('Pencil'))
      fireEvent.click(tab('Axes and grid'))
      const axes = () => scene.list[0].settings.axes
      expect(axes()).toEqual({ show: null, x: null, y: null, z: null })
      expect(screen.getByLabelText('Red axis')).toHaveValue('#d6454b')
      expect(screen.queryByRole('button', { name: 'Standard colors' })).toBeNull()
      fireEvent.change(screen.getByRole('combobox', { name: 'Axes' }), { target: { value: 'off' } })
      fireEvent.change(screen.getByLabelText('Red axis'), { target: { value: '#ff8800' } })
      act(() => void vi.advanceTimersByTime(400))
      expect(axes()).toEqual({ show: false, x: '#ff8800', y: null, z: null })
      fireEvent.click(screen.getByRole('button', { name: 'Standard colors' }))
      act(() => void vi.advanceTimersByTime(400))
      expect(axes()).toEqual({ show: false, x: null, y: null, z: null })
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers the look a SketchUp file came with, until it is taken', () => {
    const scene = fakeStylesScene()
    scene.view_style_json = () => JSON.stringify({ background: [10, 20, 30], sky: null, ground: [1, 2, 3], axes: false, sectionFill: true, sectionFillColor: [255, 0, 0] })
    render(<Host scene={scene} />)
    fireEvent.click(tab('In this model'))
    expect(scene.active).toBeNull()
    fireEvent.click(tile('From the file'))
    expect(scene.list).toHaveLength(1)
    expect(scene.list[0].settings).toMatchObject({ axes: { show: false }, background: { color: '#0a141e' }, ground: { show: true, color: '#010203' }, section: { fill: '#ff0000' } })
    expect(document.querySelectorAll('[data-style-tile="From the file"]')).toHaveLength(1)
  })

  it('renames with Enter, and Escape leaves the name', () => {
    const scene = fakeStylesScene()
    render(<Host scene={scene} />)
    fireEvent.click(tile('Pencil'))
    const name = screen.getByRole('textbox', { name: 'Name of the style' })
    fireEvent.change(name, { target: { value: 'Other' } })
    fireEvent.keyDown(name, { key: 'Escape' })
    expect(name).toHaveValue('Pencil')
    act(() => name.focus())
    fireEvent.change(name, { target: { value: 'Sketch' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(scene.list[0].name).toBe('Sketch')
  })

  it('every button says what it does when the pointer rests on it', () => {
    render(<Host scene={fakeStylesScene()} onSaveToLibrary={vi.fn()} onBackToPicture={vi.fn()} />)
    fireEvent.click(tile('Timber construction'))
    for (const name of ['Colors', 'Lines', 'Axes and grid', 'Background', 'Sky and ground', 'Watermarks', 'Section']) {
      fireEvent.click(tab(name))
      const silent = [...screen.getAllByRole('button'), ...screen.getAllByRole('tab')].filter((b) => !b.dataset.tip && !/…$/.test(b.textContent ?? ''))
      expect(silent.map((b) => b.textContent)).toEqual([])
    }
  })

  it('offers Save to Library only where there is a Library, and hands over the style', () => {
    const scene = fakeStylesScene()
    const { unmount } = render(<Host scene={scene} />)
    fireEvent.click(tile('Pencil'))
    expect(screen.queryByRole('button', { name: 'Save to Library' })).toBeNull()
    unmount()
    const onSaveToLibrary = vi.fn()
    render(<Host scene={scene} onSaveToLibrary={onSaveToLibrary} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save to Library' }))
    expect(onSaveToLibrary).toHaveBeenCalledWith(expect.objectContaining({ name: 'Pencil' }))
  })
})
