import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { atMinute, firstShadows, type ShadowSettings } from '../shadows/shadowSettings'
import type { ShadowsController } from '../shadows/useShadows'
import { ShadowsPanel } from './ShadowsPanel'

function show(settings: ShadowSettings | null) {
  const c = { settings, on: settings?.on === true, toggle: vi.fn(), change: vi.fn(), flush: vi.fn(), refresh: vi.fn() } satisfies ShadowsController
  render(<ShadowsPanel shadows={c} />)
  return c
}
const summer = firstShadows(2026, 'en')

describe('ShadowsPanel', () => {
  it('off, offers only to turn them on', () => {
    const c = show(null)
    expect(screen.queryByLabelText('Place')).toBeNull()
    fireEvent.click(screen.getByLabelText('Show shadows'))
    expect(c.toggle).toHaveBeenCalled()
  })

  it('takes a city with its clock, and says the file keeps the place', () => {
    const c = show(summer)
    expect(screen.getByLabelText<HTMLSelectElement>('Place').value).toBe('DE/Mainz')
    expect(screen.getByText(/The file keeps the place/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'AU/Sydney' } })
    expect(c.change).toHaveBeenLastCalledWith(expect.objectContaining({ place: 'Sydney', country: 'Australia', utc_offset: 600, daylight_saving: false }))
  })

  it('shows coordinates and the clock for a place of your own only', () => {
    const c = show({ ...summer, latitude: 12.5, longitude: 30.25, place: 'Somewhere', country: '' })
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Somewhere' }).selected).toBe(true)
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '123' } })
    fireEvent.blur(screen.getByLabelText('Latitude'))
    expect(c.change).toHaveBeenLastCalledWith(expect.objectContaining({ latitude: 90 }))
    fireEvent.click(screen.getByLabelText('Daylight saving time'))
    expect(c.change).toHaveBeenLastCalledWith(expect.objectContaining({ daylight_saving: false }))
  })

  it('explains a sun below the horizon, and keeps the time on its slider', () => {
    show(atMinute(summer, 60))
    expect(screen.getByText(/The sun is below the horizon now/)).toBeTruthy()
    const time = screen.getByLabelText<HTMLInputElement>('Time')
    expect([time.min, time.value]).toEqual(['60', '60'])
    // Noon by the sun is 13:29 there, and the day is 16 h 22 min long.
    expect(screen.getByText(/Sunrise 5:18.AM, sunset 9:40.PM/)).toBeTruthy()
  })

  it('a slider is a drag, a checkbox is not', () => {
    const c = show(summer)
    fireEvent.change(screen.getByLabelText('North'), { target: { value: '90' } })
    expect(c.change).toHaveBeenLastCalledWith(expect.objectContaining({ north: 90 }), false)
    fireEvent.click(screen.getByLabelText('Soft edges'))
    expect(c.change).toHaveBeenLastCalledWith(expect.objectContaining({ soft: false }))
  })
})
