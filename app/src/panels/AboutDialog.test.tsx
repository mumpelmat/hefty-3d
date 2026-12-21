import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { AboutDialog, ORIGINAL_PROJECT_URL, SOURCE_URL, STUDIO_URL } from './AboutDialog'
import { appVersionString } from '../buildInfo'

describe('AboutDialog', () => {
  it('names the origin, the studio and the source, with their addresses', () => {
    render(<AboutDialog onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: 'About Hefty' })).toBeInTheDocument()
    expect(screen.getByTestId('about-version').textContent).toBe(`Hefty ${appVersionString()}`)
    expect(screen.getByTestId('about-original').getAttribute('href')).toBe(ORIGINAL_PROJECT_URL)
    expect(screen.getByTestId('about-studio').getAttribute('href')).toBe(STUDIO_URL)
    expect(screen.getByTestId('about-source').getAttribute('href')).toBe(SOURCE_URL)
    expect(screen.getByText(/Hew by Kurt Granroth/)).toBeInTheDocument()
    expect(screen.getByText(/AGPL-3.0-only/)).toBeInTheDocument()
  })

  it('opens a link in a new tab on the web', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<AboutDialog onClose={() => {}} />)
    fireEvent.click(screen.getByTestId('about-source'))
    expect(open).toHaveBeenCalledWith(SOURCE_URL, '_blank', 'noopener')
    open.mockRestore()
  })

  it('closes with Close, Escape and a click outside', () => {
    const onClose = vi.fn()
    render(<AboutDialog onClose={onClose} />)
    fireEvent.click(screen.getByTestId('about-close'))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByTestId('about-dialog-overlay'))
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
