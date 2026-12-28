/**
 * WelcomeScreen — the launch dialog for a bare start: no file-association
 * open pending, no crash recovery to offer, primary window only (App.tsx's
 * startup-handoff effect owns that gating; this component only renders).
 *
 * Offers the three ways into the app — start modeling in the already-open
 * blank document, open a file (recents listed when the shell provides
 * them), or browse the Library's models — plus a one-dropdown unit choice (every
 * format flat, unlike Settings' system × format two-step; persisted as the
 * default, and a small-scale pick re-frames the blank scene closer), a link
 * to the getting-started guide, and a "show on startup" toggle persisted by
 * `settings/welcomeScreen.ts`.
 *
 * Layout is a branded two-panel dialog: a terracotta-tinted rail carrying
 * the mark, wordmark, version, and tagline, beside an actions pane grouping the
 * ways in. Styling is a scoped `<style>` block over the design tokens (see
 * theme/tokens.css) rather than ad-hoc inline fallbacks. Escape and the
 * overlay click both close into the blank document.
 */

import { i18n } from '@lingui/core'
import { t } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { useCallback, useLayoutEffect, type MouseEvent } from 'react'
import { isTauri } from '../io/fileHost'
import type { RecentEntry } from '../io/recents'
import { formatRelativeTime } from '../io/relativeTime'
import { LENGTH_FORMAT_OPTIONS, type LengthFormat } from '../settings/units'
import { isComposingKey } from '../input/keyboard'
import { appVersionString, isBetaBuild } from '../buildInfo'
import { HeftyLockup } from '../brand/HeftyMark'
import { useBusyReason } from './busyReason'

/** The hosted getting-started guide. */
export const GETTING_STARTED_URL = 'https://hew3d.com/learn/getting-started/'

interface WelcomeScreenProps {
  /** Recent file paths, newest first (empty on the web build). */
  recentFiles: string[]
  /** Close into the blank document ("Start modeling", Escape, overlay). */
  onClose: () => void
  /** Open the file picker. */
  onOpen: () => void
  /** Open one of the recent paths. */
  onOpenRecent: (path: string) => void
  /** Open the Library on its Models row. */
  onOpenLibraryModels: () => void
  /** Offline recents (design §"Offline recents") — the web build's
   *  IndexedDB-backed shelf (`io/recents.ts`), newest first. `undefined` on
   *  the desktop shell, which has no such store (only the path-based
   *  `recentFiles` above, from the shell's own recents.json). Distinct from
   *  `recentFiles`/`onOpenRecent`: those resolve a filesystem PATH the shell
   *  re-reads; these already carry their bytes (no re-fetch, works offline). */
  webRecents?: RecentEntry[]
  /** Open one of `webRecents`. */
  onOpenWebRecent?: (entry: RecentEntry) => void
  /** Current "show on startup" value. */
  showOnStartup: boolean
  /** Persist a new "show on startup" value. */
  onShowOnStartupChange: (show: boolean) => void
  /** The current length unit (display format). */
  unit: LengthFormat
  /** Persist a new default unit; a small-scale choice (cm/mm/inches) also
   * re-frames the blank scene closer (App.tsx owns that side effect). */
  onUnitChange: (unit: LengthFormat) => void
}

/**
 * Scoped styles for the welcome dialog. Kept as a single stylesheet (rather
 * than per-element inline objects) so cards get real :hover / :focus-visible
 * states and the layout reads in one place. All colors resolve through the
 * design tokens; `--brand` is the terracotta mark color from favicon.svg.
 */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- CSS stylesheet text, not copy
const WELCOME_CSS = `
.hw-welcome__overlay {
  position: fixed;
  inset: 0;
  background: var(--backdrop-dim);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
}
.hw-welcome {
  display: flex;
  width: min(760px, calc(100vw - 40px));
  max-height: calc(100vh - 40px);
  background: var(--surface-window);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-palette);
  box-shadow: var(--shadow-window);
  font-family: var(--font-family-ui);
  color: var(--text-secondary);
  overflow: hidden;
}

/* ---- Brand rail ------------------------------------------------------- */
.hw-welcome__rail {
  flex: 0 0 264px;
  display: flex;
  flex-direction: column;
  padding: 32px 28px;
  border-inline-end: 1px solid var(--border-panel);
  background:
    radial-gradient(120% 80% at 20% 0%, rgba(196, 93, 60, 0.26), transparent 60%),
    linear-gradient(160deg, rgba(196, 93, 60, 0.16), rgba(196, 93, 60, 0.03));
}
/* The logo lockup (brand/HeftyMark.tsx): the mark keeps its colors, the wordmark is currentColor.
   Cream on the dark rail, charcoal on the light one — both brand colors. */
.hw-welcome__lockup {
  width: 210px;
  height: auto;
  color: #f3ede3;
  filter: drop-shadow(0 3px 10px rgba(0, 0, 0, 0.28));
}
[data-theme='light'] .hw-welcome__lockup {
  color: #1b1a17;
  filter: none;
}
.hw-welcome__version {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.hw-welcome__tagline {
  margin-top: 14px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-tertiary);
}
.hw-welcome__beta {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-tertiary);
  overflow-wrap: anywhere;
}
.hw-welcome__rail-spacer {
  flex: 1 1 auto;
  min-height: 24px;
}
.hw-welcome__guide {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  font-size: 12px;
  font-weight: 500;
  color: var(--accent-base);
  text-decoration: none;
}
.hw-welcome__guide:hover {
  text-decoration: underline;
}
.hw-welcome__guide svg {
  width: 12px;
  height: 12px;
}

/* ---- Actions pane ----------------------------------------------------- */
.hw-welcome__pane {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  padding: 28px 28px 20px;
  overflow-y: auto;
  min-width: 0;
}
.hw-welcome__label {
  font-size: var(--font-size-section-header);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-section);
  margin: 0 0 8px;
}
.hw-welcome__label:not(:first-child) {
  margin-top: 20px;
}
.hw-welcome__cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hw-welcome__card {
  display: block;
  width: 100%;
  text-align: start;
  padding: 11px 13px;
  background: var(--surface-input);
  color: var(--text-primary);
  border: 1px solid var(--border-panel);
  border-radius: var(--radius-panel-item);
  font-family: var(--font-family-ui);
  font-size: var(--font-size-tool-row);
  font-weight: 500;
  cursor: pointer;
  transition: border-color 120ms ease, background 120ms ease, transform 120ms ease;
}
.hw-welcome__card:disabled {
  opacity: 0.45;
  cursor: default;
}
.hw-welcome__card:hover:not(:disabled) {
  border-color: var(--accent-border);
  background: var(--accent-tint-15);
}
.hw-welcome__card:active:not(:disabled) {
  transform: translateY(1px);
}
.hw-welcome__card:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 1px;
}
.hw-welcome__card-desc {
  display: block;
  margin-top: 3px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--text-muted);
}
.hw-welcome__recent {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 13px;
  font-weight: 400;
  white-space: nowrap;
  overflow: hidden;
}
.hw-welcome__recent-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hw-welcome__recent-time {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--text-faint);
}
.hw-welcome__recent svg {
  flex: 0 0 auto;
  width: 13px;
  height: 13px;
  color: var(--text-faint);
}

/* ---- Units ------------------------------------------------------------ */
.hw-welcome__units {
  display: flex;
  align-items: center;
  gap: 10px;
}
.hw-welcome__units select {
  padding: 6px 8px;
  background: var(--surface-input);
  color: var(--text-primary);
  border: 1px solid var(--border-panel);
  border-radius: var(--radius-control);
  font-family: var(--font-family-ui);
  font-size: 12.5px;
  cursor: pointer;
}
.hw-welcome__units select:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 1px;
}

/* ---- Footer ----------------------------------------------------------- */
.hw-welcome__footer {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: auto;
  padding-top: 22px;
}
.hw-welcome__toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--text-muted);
  cursor: pointer;
  user-select: none;
}
.hw-welcome__toggle input {
  accent-color: var(--accent-base);
  cursor: pointer;
}
.hw-welcome__start {
  margin-inline-start: auto;
  padding: 9px 24px;
  background: var(--accent-base);
  color: #fff;
  border: none;
  border-radius: var(--radius-control);
  font-family: var(--font-family-ui);
  font-size: var(--font-size-tool-row);
  font-weight: 600;
  cursor: pointer;
  transition: filter 120ms ease;
}
.hw-welcome__start:hover {
  filter: brightness(1.08);
}
.hw-welcome__start:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 2px;
}
`

/** A small folder glyph for recent-file rows. */
function FolderIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
        d="M1.8 4.2h4l1.4 1.6h7v6.4a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2Z"
      />
    </svg>
  )
}

/** An outbound-link glyph for the guide link. */
function ExternalIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 3.5H3.2v9.3h9.3V9.5" />
        <path d="M9 3.2h3.8V7" />
        <path d="M12.6 3.4 7.4 8.6" />
      </g>
    </svg>
  )
}

/** The display name of a recent path — its basename, either separator. */
function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function WelcomeScreen({
  recentFiles,
  onClose,
  onOpen,
  onOpenRecent,
  onOpenLibraryModels,
  webRecents,
  onOpenWebRecent,
  showOnStartup,
  onShowOnStartupChange,
  unit,
  onUnitChange,
}: WelcomeScreenProps) {
  const { t } = useLingui()
  // Set while a plugin command holds the document: nothing here may open one.
  const busyReason = useBusyReason()
  const held = busyReason !== undefined
  const version = appVersionString()
  const betaVersion = version
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (isComposingKey(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    },
    [onClose],
  )

  // A layout effect, so Escape works as soon as the screen is shown.
  useLayoutEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // The link is a real anchor (works in the web build, stays accessible), but a
  // Tauri webview swallows a blank-target navigation — so on desktop, hand the
  // URL to the OS default browser via the opener plugin instead.
  const handleGuideClick = useCallback((e: MouseEvent<HTMLAnchorElement>) => {
    if (!isTauri) return
    e.preventDefault()
    // Fire-and-forget, but swallow rejections: an unhandled one here would trip
    // the global reproducer-dump handler (loader.ts) and misreport a benign
    // "no browser to open the link" as a crash. Matches the .catch convention
    // on the other lazy Tauri calls in App.tsx.
    void import('@tauri-apps/plugin-opener')
      .then(({ openUrl }) => openUrl(GETTING_STARTED_URL))
      .catch(() => {
        /* best effort — nothing useful to do if the OS can't open the URL */
      })
  }, [])

  return (
    <div className="hw-welcome__overlay" onClick={onClose}>
      <style>{WELCOME_CSS}</style>
      <div
        className="hw-welcome"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t`Welcome to Hefty`}
      >
        <aside className="hw-welcome__rail">
          <HeftyLockup className="hw-welcome__lockup" />
          {!isBetaBuild() && (
            <p className="hw-welcome__version" data-testid="welcome-version">
              <Trans>Version {version}</Trans>
            </p>
          )}
          <p className="hw-welcome__tagline">
            <Trans>The intuitive, Open Source, cross-platform, solids-first 3D modeler.</Trans>
          </p>
          {isBetaBuild() && (
            <p className="hw-welcome__beta" data-testid="welcome-beta-note">
              <Trans>
                Beta build {betaVersion}. Files saved here may not open in the released Hefty.
              </Trans>
            </p>
          )}
          <div className="hw-welcome__rail-spacer" />
          <a
            className="hw-welcome__guide"
            href={GETTING_STARTED_URL}
            target="_blank"
            rel="noreferrer"
            onClick={handleGuideClick}
          >
            <Trans>Getting-started guide</Trans>
            <ExternalIcon />
          </a>
        </aside>

        <div className="hw-welcome__pane">
          {recentFiles.length > 0 && (
            <>
              <div className="hw-welcome__label">
                <Trans>Recent</Trans>
              </div>
              <div className="hw-welcome__cards">
                {recentFiles.slice(0, 5).map((path) => (
                  <button
                    key={path}
                    className="hw-welcome__card hw-welcome__recent"
                    disabled={held}
                    title={busyReason ?? path}
                    onClick={() => onOpenRecent(path)}
                  >
                    <FolderIcon />
                    <span className="hw-welcome__recent-name">{basename(path)}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Offline recents (web build only) — distinct from the path-based
              "Recent" section above (which never populates on web, since
              there's no shell recents.json to read); these already carry
              their bytes, so the workshop phone can reopen a model with no
              network at all. Omitted when empty, matching every other
              shelf's "no boilerplate empty state" convention. */}
          {webRecents !== undefined && webRecents.length > 0 && (
            <>
              <div className="hw-welcome__label">
                <Trans>Recents</Trans>
              </div>
              <div className="hw-welcome__cards">
                {webRecents.slice(0, 5).map((entry) => (
                  <button
                    key={entry.id}
                    className="hw-welcome__card hw-welcome__recent"
                    disabled={held}
                    title={busyReason}
                    onClick={() => onOpenWebRecent?.(entry)}
                  >
                    <FolderIcon />
                    <span className="hw-welcome__recent-name">{entry.name}</span>
                    <span className="hw-welcome__recent-time">{formatRelativeTime(entry.timestamp, Date.now())}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="hw-welcome__label">
            <Trans>Open</Trans>
          </div>
          <div className="hw-welcome__cards">
            <button className="hw-welcome__card" disabled={held} title={busyReason} onClick={onOpen}>
              <Trans>Open a file…</Trans>
              <span className="hw-welcome__card-desc">
                <Trans>.hew, or import SketchUp, COLLADA, glTF, or STL.</Trans>
              </span>
            </button>
            <button className="hw-welcome__card" disabled={held} title={busyReason} onClick={onOpenLibraryModels}>
              <Trans>Models in the Library…</Trans>
              <span className="hw-welcome__card-desc">
                <Trans>Finished models to open or to place in your own.</Trans>
              </span>
            </button>
          </div>

          <div className="hw-welcome__label">
            <Trans>Units</Trans>
          </div>
          <div className="hw-welcome__units">
            <select
              aria-label={t`Units`}
              value={unit}
              onChange={(e) => onUnitChange(e.target.value as LengthFormat)}
            >
              {LENGTH_FORMAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {i18n._(o.label)}
                </option>
              ))}
            </select>
          </div>

          <div className="hw-welcome__footer">
            <label className="hw-welcome__toggle">
              <input
                type="checkbox"
                checked={showOnStartup}
                onChange={(e) => onShowOnStartupChange(e.target.checked)}
              />
              <Trans>Show on startup</Trans>
            </label>
            <button className="hw-welcome__start" onClick={onClose} autoFocus>
              <Trans>Start modeling</Trans>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
