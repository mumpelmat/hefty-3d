import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, expect, it, beforeEach } from 'vitest'
import { ViewPane } from './ViewPane'
import { SettingsWindow } from './SettingsWindow'
import {
  getZoomWheelStop, setZoomWheelStop, getSmoothCamera, setSmoothCamera,
  getShowToolHints, setShowToolHints, getShowToolPointer, setShowToolPointer,
  getMeasurementsPosition, setMeasurementsPosition,
  getIconColors, setIconColors, getIconSize, setIconSize,
  DEFAULT_REFLECTIONS, getReflections, readReflections, setReflections, setRealisticMaterials,
} from './view'
import { getThemeSetting, setThemeSetting } from './theme'
import { getShowWelcome, setShowWelcome } from './welcomeScreen'
import { getStartFigure } from '../start/startFigure'

beforeEach(() => {
  setThemeSetting('auto')
  setShowWelcome(true)
  setZoomWheelStop(2)
  setSmoothCamera(true)
  setShowToolHints(true)
  setShowToolPointer(true)
  setMeasurementsPosition('top-right')
  setIconColors('color')
  setIconSize('normal')
  setRealisticMaterials(true)
  setReflections(DEFAULT_REFLECTIONS)
})

/** Renders the pane and shows one of its topics. */
function show(topic: string): void {
  render(<ViewPane />)
  open(topic)
}
const open = (topic: string) => fireEvent.click(screen.getByRole('tab', { name: topic }))

describe('ViewPane', () => {
  it('sits right after Units in the Settings window', () => {
    render(<SettingsWindow />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent).slice(0, 4)).toEqual(['Units', 'View', 'Controls', 'Editing'])
    open('View')
    open('Camera')
    expect(screen.getByText('Zoom wheel speed')).toBeInTheDocument()
  })

  it('shows today\'s behavior by default', () => {
    show('Camera')
    expect(screen.getByRole('slider', { name: 'Zoom wheel speed' })).toHaveValue('2')
    expect(screen.getByRole('checkbox', { name: 'Smooth camera moves' })).toBeChecked()
    open('Mouse pointer')
    expect(screen.getByRole('checkbox', { name: 'Show tool hints' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Show tool pointer' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Top right' })).toBeChecked()
  })

  it('the slider sets the wheel-speed stop', () => {
    show('Camera')
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom wheel speed' }), { target: { value: '4' } })
    expect(getZoomWheelStop()).toBe(4)
    expect(localStorage.getItem('hew.settings.zoomWheelSpeed')).toBe('4')
  })

  it('the switches set their settings', () => {
    show('Camera')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Smooth camera moves' }))
    open('Mouse pointer')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show tool hints' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show tool pointer' }))
    expect(getSmoothCamera()).toBe(false)
    expect(getShowToolHints()).toBe(false)
    expect(getShowToolPointer()).toBe(false)
  })

  it('sets the colors and the size of the icons', () => {
    show('Icons')
    const colors = screen.getByRole('combobox', { name: 'Icon colors' })
    const size = screen.getByRole('combobox', { name: 'Icon size' })
    expect([colors, size].map((e) => (e as HTMLSelectElement).value)).toEqual(['color', 'normal'])
    fireEvent.change(colors, { target: { value: 'single' } })
    fireEvent.change(size, { target: { value: 'large' } })
    expect([getIconColors(), getIconSize()]).toEqual(['single', 'large'])
  })

  it('sets what reflections may cost, and rests while they are off', () => {
    show('Reflections')
    const quality = screen.getByRole('combobox', { name: 'Quality' })
    fireEvent.change(quality, { target: { value: 'low' } })
    fireEvent.change(screen.getByRole('slider', { name: 'Flat mirrors' }), { target: { value: '5' } })
    fireEvent.change(screen.getByRole('slider', { name: 'Depth' }), { target: { value: '1' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Reach' }), { target: { value: '10' } })
    expect(getReflections()).toEqual({ scene: true, quality: 'low', mirrors: 5, depth: 1, reach: 10 })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reflect the model' }))
    expect(getReflections().scene).toBe(false)
    expect(quality).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Realistic Materials' }))
    expect(screen.getByRole('checkbox', { name: 'Reflect the model' })).toBeDisabled()
  })

  it('reads stored reflections member by member', () => {
    expect(readReflections(null)).toBeUndefined()
    expect(readReflections('not json')).toEqual(DEFAULT_REFLECTIONS)
    expect(readReflections('{"mirrors":99,"depth":0,"quality":"best","reach":7,"scene":false}')).toEqual({
      ...DEFAULT_REFLECTIONS, mirrors: 6, depth: 1, scene: false,
    })
  })

  it('the radio sets the Measurements box position', () => {
    show('Mouse pointer')
    fireEvent.click(screen.getByRole('radio', { name: 'Bottom right' }))
    expect(getMeasurementsPosition()).toBe('bottom-right')
    expect(screen.getByRole('radio', { name: 'Bottom right' })).toBeChecked()
  })

  it('follows a change made in another window', () => {
    show('Mouse pointer')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'hew.settings.showToolHints', newValue: 'false' }))
    })
    expect(screen.getByRole('checkbox', { name: 'Show tool hints' })).not.toBeChecked()
  })

  it('sets light or dark', () => {
    show('Appearance')
    const select = screen.getByRole('combobox', { name: 'Appearance' })
    expect(select).toHaveValue('auto')
    fireEvent.change(select, { target: { value: 'dark' } })
    expect(getThemeSetting()).toBe('dark')
    act(() => setThemeSetting('auto'))
    expect(select).toHaveValue('auto')
  })

  it('sets what a launch and a new model start with, and follows the welcome screen itself', () => {
    show('Start')
    const box = screen.getByRole('checkbox', { name: 'Show the welcome screen on startup' })
    expect(box).toBeChecked()
    fireEvent.click(box)
    expect(getShowWelcome()).toBe(false)
    act(() => setShowWelcome(true))
    expect(box).toBeChecked()
    const figure = screen.getByRole('combobox', { name: 'New models start with' })
    fireEvent.change(figure, { target: { value: 'none' } })
    expect(getStartFigure()).toBe('none')
    fireEvent.change(figure, { target: { value: 'woman' } })
  })
})
