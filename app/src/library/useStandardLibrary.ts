// Runs the standard library in the background of the document window.
import { useEffect } from 'react'
import { libraryStore } from '../io/libraryStore'
import { useCheckSources } from '../settings/checkSources'
import { useStandardLibrarySetting } from '../settings/standardLibrary'
import { defaultSourcesBinding } from './sourcesDeps'
import { loadStandardLibrary, standardLibraryRef } from './standardLibrary'

/** How long the start has to itself before anything is fetched. */
const START_MS = 4_000
const AGAIN_MS = 3600_000

/** Keeps the standard library current while the document window is open, and
 * stops following it when it is switched off (what is there stays). */
export function useStandardLibrary(): void {
  const wanted = useStandardLibrarySetting()
  const checks = useCheckSources()
  useEffect(() => {
    const ref = standardLibraryRef()
    if (ref === '' || !libraryStore().available()) return
    const stop = new AbortController()
    const pass = async (): Promise<void> => {
      try {
        const { sources, available } = defaultSourcesBinding()
        if (!available()) return
        if (wanted) await loadStandardLibrary(sources, ref, { signal: stop.signal })
        else if ((await sources.listSources()).some((s) => s.entry.source === ref && s.followed)) await sources.unfollow(ref)
      } catch {
        /* the Library stays as it is */
      }
    }
    if (wanted && !checks) return
    const first = setTimeout(() => void pass(), wanted ? START_MS : 0)
    const again = wanted ? setInterval(() => void pass(), AGAIN_MS) : undefined
    return () => {
      stop.abort()
      clearTimeout(first)
      clearInterval(again)
    }
  }, [wanted, checks])
}
