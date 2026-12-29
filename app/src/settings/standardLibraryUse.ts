/** What Settings says about the standard library: whether this build has one,
 * and how much of it is here. */
import { plural, t } from '@lingui/core/macro'
import { useEffect, useState } from 'react'
import { libraryStore } from '../io/libraryStore'
import { formatBytes } from '../library/libraryModel'
import { standardLibraryRef, standardLibraryUse } from '../library/standardLibrary'

export function useStandardLibraryUse(): { offered: boolean; line: string | null } {
  const [use, setUse] = useState<{ items: number; bytes: number } | null>(null)
  const available = libraryStore().available()
  useEffect(() => {
    if (!available) return
    let live = true
    const read = (): void => {
      standardLibraryUse().then((u) => { if (live) setUse(u) }).catch(() => {})
    }
    read()
    const off = libraryStore().subscribeSources(read)
    return () => {
      live = false
      off()
    }
  }, [available])
  const offered = available && standardLibraryRef() !== ''
  if (use === null) return { offered, line: null }
  const size = formatBytes(use.bytes)
  const items = plural(use.items, { one: '# item', other: '# items' })
  return { offered, line: t`Loaded: ${items}, ${size}.` }
}
