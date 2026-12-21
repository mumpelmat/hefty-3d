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
    sectionChecked: false,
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
    expect(button('toggle-parallel-projection')).toHaveAttribute('aria-pressed', 'true')
    // The standard views act once; they hold no state.
    expect(button('view-top')).not.toHaveAttribute('aria-pressed')
    expect(screen.getByRole('button', { name: 'Grid' })).toBe(button('toggle-grid'))
  })

  it('runs the menu command of each button', () => {
    const onCommand = vi.fn()
    render(<DisplayBar {...props({ onCommand })} />)
    for (const id of [
      'toggle-xray', 'toggle-wireframe', 'toggle-axes', 'toggle-part-axes', 'toggle-grid', 'toggle-guides',
      'toggle-tangent-edges', 'toggle-section-active', 'toggle-parallel-projection',
      'view-iso', 'view-top', 'view-front', 'view-right', 'view-back', 'view-left', 'view-bottom', 'view-home',
    ]) {
      fireEvent.click(button(id))
      expect(onCommand).toHaveBeenLastCalledWith(id)
    }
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

  it('Section Cut is disabled while no section plane is placed', () => {
    const onCommand = vi.fn()
    render(<DisplayBar {...props({ onCommand, sectionExists: false })} />)
    expect(button('toggle-section-active')).toBeDisabled()
    fireEvent.click(button('toggle-section-active'))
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
