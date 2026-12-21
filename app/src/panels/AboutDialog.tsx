/**
 * AboutDialog — Help ▸ About Hefty. Names the project Hefty is based on,
 * links to this fork's source (the AGPL's offer of source to people who use
 * the program over a network) and to NoFog Studio, and shows the version.
 */

import { useEffect } from 'react'
import { Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { isComposingKey } from '../input/keyboard'
import { appVersionString } from '../buildInfo'
import { openExternal } from './ReportBugDialog'
import bannerUrl from '../brand/hefty-banner.jpg'

// oxlint-disable lingui/no-unlocalized-strings -- addresses, not copy
export const ORIGINAL_PROJECT_URL = 'https://hew3d.com'
export const SOURCE_URL = 'https://github.com/mumpelmat/hefty-3d'
export const STUDIO_URL = 'https://nofogstudio.de'
// oxlint-enable lingui/no-unlocalized-strings

interface AboutDialogProps {
  onClose: () => void
}

const OVERLAY_STYLE: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'var(--backdrop-dim, rgba(0,0,0,0.6))',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 2000,
}

const DIALOG_STYLE: React.CSSProperties = {
  background: 'var(--surface-overlay, #2a2a2a)',
  border: '1px solid var(--border-strong, #4a4a4a)',
  borderRadius: 'var(--radius-control, 6px)',
  boxShadow: 'var(--shadow-palette, 0 8px 32px rgba(0,0,0,0.6))',
  width: '480px',
  maxWidth: 'calc(100vw - 32px)',
  overflow: 'hidden',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)',
  color: 'var(--text-secondary, #ddd)',
}

const BANNER_STYLE: React.CSSProperties = { display: 'block', width: '100%', height: 'auto' }

const BODY_STYLE: React.CSSProperties = {
  padding: '16px 24px 20px',
  fontSize: 'var(--font-size-body, 13px)',
  lineHeight: '1.5',
}

const VERSION_STYLE: React.CSSProperties = {
  fontSize: '15px',
  fontWeight: 600,
  color: 'var(--text-primary, #eee)',
  marginBottom: '10px',
}

const PARAGRAPH_STYLE: React.CSSProperties = { margin: '0 0 10px' }

const SMALL_STYLE: React.CSSProperties = {
  ...PARAGRAPH_STYLE,
  fontSize: '12px',
  color: 'var(--text-tertiary, #aaa)',
}

const LINK_STYLE: React.CSSProperties = { color: 'var(--accent-base, #6aa0ff)', textDecoration: 'none' }

const BUTTON_ROW_STYLE: React.CSSProperties = { display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }

const CLOSE_STYLE: React.CSSProperties = {
  padding: '6px 20px',
  background: 'var(--accent-base, #3a5e9e)',
  color: 'var(--accent-text-strong, #fff)',
  border: 'none',
  borderRadius: 'var(--radius-control, 4px)',
  fontSize: 'var(--font-size-menu-item, 13px)',
  fontFamily: 'var(--font-family-ui, system-ui, sans-serif)',
  cursor: 'pointer',
}

/** A real anchor (accessible, works on the web), handed to the OS browser
 *  on desktop, where a webview swallows a blank-target navigation. */
function ExternalLink({ href, testId, children }: { href: string; testId: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={LINK_STYLE}
      data-testid={testId}
      onClick={(e) => {
        e.preventDefault()
        openExternal(href)
      }}
    >
      {children}
    </a>
  )
}

export function AboutDialog({ onClose }: AboutDialogProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isComposingKey(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  const heading = t`About Hefty`
  const version = appVersionString()
  return (
    <div style={OVERLAY_STYLE} onClick={onClose} data-testid="about-dialog-overlay">
      <div
        style={DIALOG_STYLE}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        data-testid="about-dialog"
      >
        <img src={bannerUrl} alt={t`Hefty by NoFog Studio`} style={BANNER_STYLE} />
        <div style={BODY_STYLE}>
          <div style={VERSION_STYLE} data-testid="about-version">
            <Trans>Hefty {version}</Trans>
          </div>
          <p style={PARAGRAPH_STYLE}>
            <Trans>
              Hefty is based on Hew by Kurt Granroth and its contributors:{' '}
              <ExternalLink href={ORIGINAL_PROJECT_URL} testId="about-original">hew3d.com</ExternalLink>
            </Trans>
          </p>
          <p style={PARAGRAPH_STYLE}>
            <Trans>
              Made by NoFog Studio:{' '}
              <ExternalLink href={STUDIO_URL} testId="about-studio">nofogstudio.de</ExternalLink>
            </Trans>
          </p>
          <p style={PARAGRAPH_STYLE}>
            <Trans>
              Source code:{' '}
              <ExternalLink href={SOURCE_URL} testId="about-source">github.com/mumpelmat/hefty-3d</ExternalLink>
            </Trans>
          </p>
          <p style={SMALL_STYLE}>
            <Trans>
              Licensed under the GNU AGPL-3.0-only with the Hew Plugin API Exception. Hefty is not the official
              Hew and is not endorsed by the Hew project.
            </Trans>
          </p>
          <div style={BUTTON_ROW_STYLE}>
            <button style={CLOSE_STYLE} onClick={onClose} autoFocus data-testid="about-close">
              <Trans>Close</Trans>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
