/**
 * The assistant panel's Claude Desktop block: one button that puts Hew into
 * Claude Desktop's MCP servers (assistant/claudeDesktop.ts), so a person
 * with a Claude subscription drives Hew from there without an API key.
 *
 * The button is offered only when it can work. Otherwise the block says why
 * (Claude Desktop not installed, no `hew-cli` beside this build, a settings
 * file that is not valid JSON) and offers what helps instead.
 */

import { useCallback, useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import {
  CLAUDE_DESKTOP_DOWNLOAD_URL,
  canConnect,
  type ClaudeDesktopBridge,
  type ClaudeDesktopStatus,
} from '../assistant/claudeDesktop'

export interface ClaudeDesktopSectionProps {
  bridge: ClaudeDesktopBridge
  openExternal: (url: string) => void
  buttonStyle: React.CSSProperties
  primaryStyle: React.CSSProperties
  faintStyle: React.CSSProperties
}

export function ClaudeDesktopSection({ bridge, openExternal, buttonStyle, primaryStyle, faintStyle }: ClaudeDesktopSectionProps) {
  const [status, setStatus] = useState<ClaudeDesktopStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setStatus(await bridge.status())
    } catch {
      setStatus(null)
    }
  }, [bridge])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const run = async (op: () => Promise<ClaudeDesktopStatus>) => {
    setBusy(true)
    setFailed(false)
    try {
      setStatus(await op())
    } catch {
      setFailed(true)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  if (status === null) return null
  const link = { ...buttonStyle, border: 'none', background: 'none', textDecoration: 'underline', padding: '3px 0' }

  return (
    <section
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- a product name, not copy
      aria-label="Claude Desktop"
      style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingBottom: '8px', borderBottom: '1px solid var(--border-subtle, #444)' }}
    >
      <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
        <Trans>Use your Claude subscription</Trans>
      </div>
      {status.connected ? (
        <>
          <div role="status" style={faintStyle}>
            <Trans>
              Hefty is set up in Claude Desktop. Restart Claude Desktop if it is open, then ask it about your model there.
            </Trans>
          </div>
          <div>
            <button type="button" style={buttonStyle} disabled={busy} onClick={() => void run(() => bridge.disconnect())}>
              <Trans>Remove from Claude Desktop</Trans>
            </button>
          </div>
        </>
      ) : !status.installed ? (
        <>
          <div style={faintStyle}>
            <Trans>Claude Desktop is not installed on this computer. Install it, sign in, open it once, then come back here.</Trans>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" style={link} onClick={() => openExternal(CLAUDE_DESKTOP_DOWNLOAD_URL)}>
              <Trans>Get Claude Desktop</Trans>
            </button>
            <button type="button" style={link} onClick={() => void refresh()}>
              <Trans>Check again</Trans>
            </button>
          </div>
        </>
      ) : !status.cli ? (
        <div style={faintStyle}>
          <Trans>This build of Hefty has no hew-cli beside it, so Claude Desktop could not start it. An installed Hefty has it.</Trans>
        </div>
      ) : !status.configReadable ? (
        <>
          <div style={faintStyle}>
            <Trans>
              Claude Desktop’s settings file is not valid JSON, so Hefty leaves it alone. Fix it in Claude Desktop’s
              Settings ▸ Developer ▸ Edit Config, then check again.
            </Trans>
          </div>
          <div>
            <button type="button" style={link} onClick={() => void refresh()}>
              <Trans>Check again</Trans>
            </button>
          </div>
        </>
      ) : (
        canConnect(status) && (
          <>
            <div style={faintStyle}>
              <Trans>
                Let Claude Desktop work with the model open in Hefty, with the Claude plan you already have. No API key
                needed.
              </Trans>
            </div>
            <div>
              <button type="button" style={primaryStyle} disabled={busy} onClick={() => void run(() => bridge.connect())}>
                <Trans>Connect Claude Desktop</Trans>
              </button>
            </div>
          </>
        )
      )}
      {failed && (
        <div role="alert" style={{ color: 'var(--status-leaky)' }}>
          <Trans>Hefty could not write Claude Desktop’s settings file. Check that you may change it, then try again.</Trans>
        </div>
      )}
    </section>
  )
}
