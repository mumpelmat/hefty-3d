/**
 * Welcome-screen visibility — module-level singleton.
 *
 * One boolean: whether the welcome screen appears on a bare launch (no
 * file-association open, no recovery prompt, primary window). Default on. It
 * is set on the welcome screen itself and in Settings ▸ View ▸ Start, which
 * may be another window, so it syncs like settings/sceneTransitions.ts:
 *   - Persisted to localStorage under `hew.settings.showWelcome`.
 *   - Broadcast between Tauri webview windows via 'settings-changed'.
 *   - The browser 'storage' event covers same-origin web tabs.
 *
 * File ▸ New with Welcome Screen shows the screen whatever this says.
 */

import { isTauri } from '../io/fileHost'

const STORAGE_KEY = 'hew.settings.showWelcome'
const DEFAULT_SHOW_WELCOME = true

function isBoolString(v: unknown): v is string {
  return v === 'true' || v === 'false'
}

function loadInitial(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (isBoolString(raw)) return raw === 'true'
  } catch {
    /* ignore — privacy mode / unavailable storage */
  }
  return DEFAULT_SHOW_WELCOME
}

let currentShowWelcome: boolean = loadInitial()
const subscribers = new Set<(on: boolean) => void>()

function notify(): void {
  for (const cb of subscribers) cb(currentShowWelcome)
}

/** Whether the welcome screen shows on a bare launch (default true). */
export function getShowWelcome(): boolean {
  return currentShowWelcome
}

/**
 * Set whether it shows on startup. Persists to localStorage, notifies local subscribers, and
 * broadcasts to other windows (Tauri global event; the 'storage' event
 * covers same-origin web tabs automatically).
 */
export function setShowWelcome(on: boolean): void {
  currentShowWelcome = on
  try {
    localStorage.setItem(STORAGE_KEY, String(on))
  } catch {
    /* ignore quota / privacy-mode errors */
  }
  notify()
  broadcastTauri(on)
}

/** Subscribe to changes (local + cross-window). Returns an unsubscribe fn. */
export function subscribe(cb: (on: boolean) => void): () => void {
  subscribers.add(cb)
  return () => subscribers.delete(cb)
}

// ---------------------------------------------------------------------------
// Cross-window sync
// ---------------------------------------------------------------------------

let tauriEmit: ((event: string, payload?: unknown) => Promise<void>) | null = null

function broadcastTauri(on: boolean): void {
  if (!isTauri) return
  if (tauriEmit !== null) {
    tauriEmit('settings-changed', { showWelcome: on }).catch(() => { /* ignore */ })
    return
  }
  import('@tauri-apps/api/event').then(({ emit }) => {
    tauriEmit = emit
    return emit('settings-changed', { showWelcome: on })
  }).catch(() => { /* ignore */ })
}

function applyExternal(next: unknown): void {
  if (typeof next !== 'boolean' || next === currentShowWelcome) return
  currentShowWelcome = next
  notify()
}

// Refresh the singleton + notify subscribers when the OTHER window changes
// the setting. Two channels:
//   - Tauri global event 'settings-changed' (separate webview windows).
//   - Browser 'storage' event (same-origin web tabs).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY) return
    if (isBoolString(ev.newValue)) {
      applyExternal(ev.newValue === 'true')
    }
  })

  if (isTauri) {
    import('@tauri-apps/api/event').then(({ listen }) => {
      return listen<{ showWelcome?: unknown }>('settings-changed', (event) => {
        applyExternal(event.payload?.showWelcome)
      })
    }).catch(() => { /* ignore */ })
  }
}
