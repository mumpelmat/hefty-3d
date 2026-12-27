import { render, screen, fireEvent, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MatchPictureDialog } from './MatchPictureDialog'

const picture = new Blob(['x'], { type: 'image/png' })

/** A picture that is loaded as soon as it has an address. */
class Loaded {
  onload: (() => void) | null = null
  naturalWidth = 1500
  naturalHeight = 1000
  set src(_: string) { queueMicrotask(() => this.onload?.()) }
}

describe('MatchPictureDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', Loaded)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const open = async () => {
    const onUse = vi.fn()
    const onCancel = vi.fn()
    render(<MatchPictureDialog picture={picture} lines={null} onUse={onUse} onCancel={onCancel} />)
    await act(async () => { await Promise.resolve() })
    return { onUse, onCancel }
  }

  it('gives a camera and the lines, scaled by the known length', async () => {
    const { onUse } = await open()
    const length = screen.getByRole('textbox', { name: 'Known length' })
    fireEvent.change(length, { target: { value: '1 m' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    fireEvent.change(length, { target: { value: '3 m' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    const [[one], [three, lines]] = onUse.mock.calls
    expect(lines.meters).toBeCloseTo(3)
    for (const i of [0, 1, 2]) expect(three.eye[i]).toBeCloseTo(3 * one.eye[i], 6)
    expect(one.eye[2]).toBeGreaterThan(0)
  })

  it('moves a point with the arrow keys', async () => {
    const { onUse } = await open()
    const origin = screen.getByRole('button', { name: 'Origin of the model' })
    const before = Number(origin.getAttribute('cx'))
    fireEvent.keyDown(origin, { key: 'ArrowRight', shiftKey: true })
    expect(Number(origin.getAttribute('cx'))).toBeCloseTo(before + 10, 3)
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    expect(onUse).toHaveBeenCalledTimes(1)
  })

  it('says what is wrong and holds Use back', async () => {
    const { onUse, onCancel } = await open()
    fireEvent.change(screen.getByRole('textbox', { name: 'Known length' }), { target: { value: 'long' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Type a length')
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    expect(onUse).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
