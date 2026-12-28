import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MaterialDeleteDialog } from './MaterialDeleteDialog'

const others = [{ id: 5n, name: 'Oak' }, { id: 7n, name: 'Slate' }]

function show(over: Partial<Parameters<typeof MaterialDeleteDialog>[0]> = {}) {
  const onConfirm = vi.fn()
  render(<MaterialDeleteDialog name="Brick" usage={3} others={others} blocked={null} onConfirm={onConfirm} onCancel={vi.fn()} {...over} />)
  return onConfirm
}

describe('MaterialDeleteDialog', () => {
  it('deletes without a replacement by default, and says what that does', () => {
    const onConfirm = show()
    expect(screen.getByText(/"Brick" is used on 3 faces/)).toBeInTheDocument()
    expect(screen.getByText(/goes back to the default material/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledWith(null)
  })

  it('replaces with the material chosen; choosing one checks the box', () => {
    const onConfirm = show()
    fireEvent.change(screen.getByLabelText('Material to use instead'), { target: { value: '7' } })
    expect(screen.getByRole('checkbox', { name: 'Replace it with' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Replace and Delete' }))
    expect(onConfirm).toHaveBeenCalledWith(7n)
  })

  it('offers no replacement when there is no other material', () => {
    show({ others: [] })
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('says why it cannot be deleted before the click', () => {
    const onConfirm = show({ blocked: 'It is locked.' })
    expect(screen.getByRole('alert')).toHaveTextContent('It is locked.')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
