/**
 * "Load the standard library" (Settings ▸ Folders): whether the Library is
 * filled with the standard library and kept current (`library/standardLibrary.ts`).
 * On by default. Stored like `checkSources.ts`.
 */

import { msg } from '@lingui/core/macro'
import { useLayoutEffect, useState } from 'react'

export const STANDARD_LIBRARY_LABEL = msg`Load the standard library`
export const STANDARD_LIBRARY_HELP = msg`Hefty fetches ready-made models, components, materials and styles from GitHub into your Library and keeps them current while the switch above is on. Items you changed or deleted are left alone. Hefty sends nothing about you or your models; GitHub sees your IP address, as with any download. Turn this off and what is loaded stays.`

const STORAGE_KEY = 'hew.settings.standardLibrary'
const CHANGE_EVENT = 'hew:standard-library'

export function getStandardLibrary(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setStandardLibrary(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'true' : 'false')
  } catch {
    /* storage unavailable: the choice lasts until the window closes */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** The setting, kept current across this window and the others. */
export function useStandardLibrarySetting(): boolean {
  const [on, setOn] = useState(getStandardLibrary)
  useLayoutEffect(() => {
    const read = (): void => setOn(getStandardLibrary())
    const onStorage = (e: StorageEvent): void => {
      if (e.key === null || e.key === STORAGE_KEY) read()
    }
    window.addEventListener(CHANGE_EVENT, read)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(CHANGE_EVENT, read)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return on
}
