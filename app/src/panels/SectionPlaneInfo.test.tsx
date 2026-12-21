import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SectionPlaneInfo } from './SectionPlaneInfo'

const plane = { id: 3, name: 'Section Plane 3', origin: [0, 0, 1] as [number, number, number], normal: [0, 0, 1] as [number, number, number], active: true }

describe('SectionPlaneInfo', () => {
  it('shows the name, the id and whether the plane cuts', () => {
    render(<SectionPlaneInfo plane={plane} onRename={vi.fn()} onSetActive={vi.fn()} />)
    expect(screen.getByLabelText('Section plane name')).toHaveValue('Section Plane 3')
    expect(screen.getByTestId('section-plane-id')).toHaveTextContent('3')
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('renames on Enter and leaves an unchanged name alone', () => {
    const onRename = vi.fn()
    render(<SectionPlaneInfo plane={plane} onRename={onRename} onSetActive={vi.fn()} />)
    const field = screen.getByLabelText('Section plane name')
    fireEvent.focus(field)
    fireEvent.blur(field)
    expect(onRename).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: '  Front  ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.blur(field)
    expect(onRename).toHaveBeenCalledWith(3, 'Front')
  })

  it('Escape gives the name back', () => {
    const onRename = vi.fn()
    render(<SectionPlaneInfo plane={plane} onRename={onRename} onSetActive={vi.fn()} />)
    const field = screen.getByLabelText('Section plane name')
    fireEvent.change(field, { target: { value: 'Other' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(field).toHaveValue('Section Plane 3')
  })

  it('the Active box turns the cut off and on', () => {
    const onSetActive = vi.fn()
    render(<SectionPlaneInfo plane={plane} onRename={vi.fn()} onSetActive={onSetActive} />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(onSetActive).toHaveBeenCalledWith(3, false)
  })

  it('reads only while the document is busy', () => {
    render(<SectionPlaneInfo plane={plane} busyReason="Busy" onRename={vi.fn()} onSetActive={vi.fn()} />)
    expect(screen.getByLabelText('Section plane name')).toHaveAttribute('readonly')
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })
})
