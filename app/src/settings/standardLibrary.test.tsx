/** "Load the standard library": in both settings renderings, tied to the switch
 * that lets Hefty look at sources at all. */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { libraryStore, type LibraryStore } from '../io/libraryStore'
import { standardLibraryRef } from '../library/standardLibrary'
import { setCheckSources } from './checkSources'
import { FluentSettingsPage } from './FluentSettingsPage'
import { FoldersPane } from './FoldersPane'
import { getStandardLibrary } from './standardLibrary'

vi.mock('../io/libraryStore', () => ({ libraryStore: vi.fn() }))

const LABEL = 'Load the standard library'

beforeEach(() => {
  localStorage.clear()
  const file = { hew: 1, sources: [{ source: standardLibraryRef(), sync: { have: ['a', 'b'], bytes: 3 * 1024 * 1024 } }] }
  vi.mocked(libraryStore).mockReturnValue({
    available: () => true,
    folderInfo: () => Promise.resolve({ path: '/tmp/Hefty Library' }),
    capabilities: () => ({ canReveal: true, canChooseFolder: true, canDownload: false }),
    readSources: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(file))),
    subscribeSources: () => () => {},
    subscribe: () => () => {},
  } as unknown as LibraryStore)
})

describe('the standard library switch', () => {
  it('is on by default, saves at once and says what is loaded', async () => {
    render(<FoldersPane />)
    const box = screen.getByLabelText<HTMLInputElement>(LABEL)
    expect(box.checked).toBe(true)
    expect((await screen.findByTestId('settings-standard-library-use')).textContent).toBe('Loaded: 2 items, 3.0 MB.')
    fireEvent.click(box)
    expect(getStandardLibrary()).toBe(false)
  })

  it('stands still while Hefty may not look at sources', () => {
    setCheckSources(false)
    render(<FoldersPane />)
    const box = screen.getByLabelText<HTMLInputElement>(LABEL)
    expect([box.checked, box.disabled]).toEqual([false, true])
  })

  it('is in the Windows settings too', () => {
    render(<FluentSettingsPage onBack={() => {}} onManagePlugins={() => {}} />)
    fireEvent.click(screen.getByRole('switch', { name: LABEL }))
    expect(getStandardLibrary()).toBe(false)
  })
})
