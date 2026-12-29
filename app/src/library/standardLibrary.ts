/* oxlint-disable lingui/no-unlocalized-strings -- identifiers, addresses and storage keys; no user-visible text */
// The standard library: one source every Library has from the start, kept
// current by itself (`Sources.sync`) in the background. Everything it brings
// lands in the Library folder as an ordinary item with its note, so what
// works on an item of any other source works on these.
//
// Quiet by design: with no connection, or with nothing published, the Library
// is simply as it was.

import { libraryStore } from '../io/libraryStore'
import { getCheckSources } from '../settings/checkSources'
import { getStandardLibrary } from '../settings/standardLibrary'
import { catalogUrlFor } from './catalogUrl'
import type { SourceErrorCode, SourceEntry, Sources } from './sources'

const DEFAULT_REF = 'github:mumpelmat/hefty-catalog@library'

interface Env {
  VITE_HEW_STANDARD_LIBRARY?: string | undefined
  VITE_HEW_CATALOG_URL?: string | undefined
}

/** The standard library's address in this build; '' when it has none.
 * `VITE_HEW_STANDARD_LIBRARY` replaces it. A build that hides the catalog
 * reads nothing of ours, this included, unless it names an address. */
export function standardLibraryFor(env: Env): string {
  const set = env.VITE_HEW_STANDARD_LIBRARY
  if (set !== undefined) return set.trim()
  return catalogUrlFor(env) === '' ? '' : DEFAULT_REF
}

export function standardLibraryRef(): string {
  return standardLibraryFor(import.meta.env as Env)
}

/** The source that keeps itself current now, or null: for it the Library asks
 * nothing and counts nothing. */
export function automaticSource(): string | null {
  const ref = standardLibraryRef()
  return ref !== '' && getStandardLibrary() && getCheckSources() ? ref : null
}

const TRIED_KEY = 'hew.library.standardTried'
const RETRY_MS = 6 * 3600_000
/** Failures that say nothing about the source: it is asked again next time. */
const NO_ANSWER: ReadonlySet<SourceErrorCode> = new Set<SourceErrorCode>(['offline', 'network', 'timeout', 'busy'])

function triedLately(now: number): boolean {
  try {
    const at = Number(localStorage.getItem(TRIED_KEY))
    return at > 0 && now - at < RETRY_MS
  } catch {
    return false
  }
}

function setTried(now: number): void {
  try {
    localStorage.setItem(TRIED_KEY, String(now))
  } catch {
    /* no storage: asked again at the next start */
  }
}

/** One background pass: links the source the first time, then takes what is
 * new and changed when that is due. */
export async function loadStandardLibrary(
  sources: Pick<Sources, 'listSources' | 'addSource' | 'sync' | 'syncDue'>,
  ref: string,
  opts: { signal?: AbortSignal; now?: number } = {},
): Promise<void> {
  const now = opts.now ?? Date.now()
  const linked = (await sources.listSources()).some((s) => s.entry.source === ref)
  if (!linked) {
    if (triedLately(now)) return
    const added = await sources.addSource(ref)
    if ('off' in added) return
    if (!added.ok) {
      if (!NO_ANSWER.has(added.code)) setTried(now)
      return
    }
  } else if (!(await sources.syncDue(ref))) return
  if (opts.signal?.aborted === true) return
  await sources.sync(ref, opts.signal !== undefined ? { signal: opts.signal } : {})
}

/** What the standard library holds here, for Settings; null when nothing of it
 * was loaded. Read from the sources file alone. */
export async function standardLibraryUse(): Promise<{ items: number; bytes: number } | null> {
  const ref = standardLibraryRef()
  const bytes = ref === '' ? null : await libraryStore().readSources()
  if (bytes === null) return null
  const { sources } = JSON.parse(new TextDecoder().decode(bytes)) as { sources?: SourceEntry[] }
  const sync = sources?.find((s) => s.source === ref)?.sync
  return sync == null || sync.have.length === 0 ? null : { items: sync.have.length, bytes: sync.bytes }
}
