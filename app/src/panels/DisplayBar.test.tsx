import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DisplayBar, type DisplayBarProps } from './DisplayBar'

function props(over: Partial<DisplayBarProps> = {}): DisplayBarProps {
  return {
    renderMode: 'shaded',
    showAxes: true,
    showPartAxes: false,
    showGrid: true,
    showGuides: true,
    showTangentEdges: false,
    ambientOcclusion: false,
    shadows: false,
    clay: false,
    clayKeepsTransparent: true,
    showSectionPlanes: true,
    sectionExists: true,
    parallelProjection: false,
    onCommand: vi.fn(),
    ...over,
  }
}

const button = (command: string) => document.querySelector(`[data-display-command="${command}"]`) as HTMLButtonElement

describe('DisplayBar', () => {
  it('is a toolbar whose switches show their state', () => {
    render(<DisplayBar {...props({ renderMode: 'xray', showPartAxes: true, parallelProjection: true })} />)
    expect(screen.getByRole('toolbar', { name: 'Display Bar' })).toBeInTheDocument()
    expect(button('display-shaded')).toHaveAttribute('aria-pressed', 'false')
    expect(button('toggle-xray')).toHaveAttribute('aria-pressed', 'true')
    expect(button('toggle-wireframe')).toHaveAttribute('aria-pressed', 'false')
    expect(button('toggle-axes')).toHaveAttribute('aria-pressed', 'true')
    expect(button('toggle-part-axes')).toHaveAttribute('aria-pressed', 'true')
    expect(button('toggle-tangent-edges')).toHaveAttribute('aria-pressed', 'false')
    expect(button('toggle-section-planes')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Grid' })).toBe(button('toggle-grid'))
  })

  it('runs the menu command of each button', () => {
    const onCommand = vi.fn()
    render(<DisplayBar {...props({ onCommand })} />)
    for (const id of [
      'toggle-xray', 'toggle-wireframe', 'toggle-axes', 'toggle-part-axes', 'toggle-grid', 'toggle-guides',
      'toggle-tangent-edges', 'toggle-section-planes', 'toggle-parallel-projection',
    ]) {
      fireEvent.click(button(id))
      expect(onCommand).toHaveBeenLastCalledWith(id)
    }
  })

  it('shows the clay view, and what it does with glass only while it is on', () => {
    const onCommand = vi.fn()
    const { rerender } = render(<DisplayBar {...props({ onCommand })} />)
    expect(button('toggle-clay')).toHaveAttribute('aria-pressed', 'false')
    expect(button('toggle-clay-transparent')).toBeDisabled()
    fireEvent.click(button('toggle-clay'))
    expect(onCommand).toHaveBeenLastCalledWith('toggle-clay')
    rerender(<DisplayBar {...props({ onCommand, clay: true })} />)
    expect(button('toggle-clay')).toHaveAttribute('aria-pressed', 'true')
    expect(button('toggle-clay-transparent')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button('toggle-clay-transparent'))
    expect(onCommand).toHaveBeenLastCalledWith('toggle-clay-transparent')
    rerender(<DisplayBar {...props({ onCommand, clay: true, clayKeepsTransparent: false })} />)
    expect(button('toggle-clay-transparent')).toHaveAttribute('aria-pressed', 'false')
  })

  it('Shaded turns off the mode that is on, and does nothing when already shaded', () => {
    const onCommand = vi.fn()
    const { rerender } = render(<DisplayBar {...props({ onCommand })} />)
    fireEvent.click(button('display-shaded'))
    expect(onCommand).not.toHaveBeenCalled()
    rerender(<DisplayBar {...props({ onCommand, renderMode: 'xray' })} />)
    fireEvent.click(button('display-shaded'))
    expect(onCommand).toHaveBeenLastCalledWith('toggle-xray')
    rerender(<DisplayBar {...props({ onCommand, renderMode: 'wireframe' })} />)
    fireEvent.click(button('display-shaded'))
    expect(onCommand).toHaveBeenLastCalledWith('toggle-wireframe')
  })

  it('leaves the standard views to the view cube', () => {
    render(<DisplayBar {...props()} />)
    expect(document.querySelectorAll('[data-display-command^="view-"]')).toHaveLength(0)
  })

  it('the projection button names and draws the projection that is on', () => {
    const { rerender } = render(<DisplayBar {...props({ parallelProjection: false })} />)
    const perspective = button('toggle-parallel-projection').innerHTML
    expect(screen.getByRole('button', { name: 'Perspective' })).toBe(button('toggle-parallel-projection'))
    rerender(<DisplayBar {...props({ parallelProjection: true })} />)
    expect(screen.getByRole('button', { name: 'Parallel Projection' })).toBe(button('toggle-parallel-projection'))
    expect(button('toggle-parallel-projection').innerHTML).not.toBe(perspective)
  })

  it('Section Planes is disabled while no section plane is placed', () => {
    const onCommand = vi.fn()
    render(<DisplayBar {...props({ onCommand, sectionExists: false })} />)
    expect(button('toggle-section-planes')).toBeDisabled()
    fireEvent.click(button('toggle-section-planes'))
    expect(onCommand).not.toHaveBeenCalled()
  })

  it('Ambient Occlusion shows its state and runs its command', () => {
    const onCommand = vi.fn()
    const { rerender } = render(<DisplayBar {...props({ onCommand })} />)
    expect(button('toggle-ambient-occlusion').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button('toggle-ambient-occlusion'))
    expect(onCommand).toHaveBeenCalledWith('toggle-ambient-occlusion')
    rerender(<DisplayBar {...props({ onCommand, ambientOcclusion: true })} />)
    expect(button('toggle-ambient-occlusion').getAttribute('aria-pressed')).toBe('true')
  })
})
