/**
 * The Claude Desktop block of the assistant panel: the button only where
 * it can work, the reason otherwise, and the panel without it on the web.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ClaudeDesktopSection } from './ClaudeDesktopSection'
import { AssistantPanel } from './AssistantPanel'
import { memoryKeyStore } from '../assistant/assistantTransport'
import { CLAUDE_DESKTOP_DOWNLOAD_URL, type ClaudeDesktopBridge, type ClaudeDesktopStatus } from '../assistant/claudeDesktop'

const READY: ClaudeDesktopStatus = { installed: true, cli: true, configReadable: true, connected: false }

function bridge(initial: ClaudeDesktopStatus, connect?: () => Promise<ClaudeDesktopStatus>) {
  let current = initial
  return {
    status: vi.fn(() => Promise.resolve(current)),
    connect: vi.fn(connect ?? (() => Promise.resolve((current = { ...current, connected: true })))),
    disconnect: vi.fn(() => Promise.resolve((current = { ...current, connected: false }))),
  } satisfies ClaudeDesktopBridge
}

function renderSection(b: ClaudeDesktopBridge, openExternal = vi.fn()) {
  render(<ClaudeDesktopSection bridge={b} openExternal={openExternal} buttonStyle={{}} primaryStyle={{}} faintStyle={{}} />)
  return { openExternal }
}

describe('ClaudeDesktopSection', () => {
  it('connects, says to restart Claude Desktop, and can take Hefty out again', async () => {
    const b = bridge(READY)
    renderSection(b)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Claude Desktop' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/Restart Claude Desktop/)
    expect(b.connect).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Claude Desktop' }))
    expect(await screen.findByRole('button', { name: 'Connect Claude Desktop' })).toBeInTheDocument()
    expect(b.disconnect).toHaveBeenCalledTimes(1)
  })

  it('offers the download instead of a button when Claude Desktop is not installed', async () => {
    const { openExternal } = renderSection(bridge({ ...READY, installed: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'Get Claude Desktop' }))
    expect(openExternal).toHaveBeenCalledWith(CLAUDE_DESKTOP_DOWNLOAD_URL)
    expect(screen.queryByRole('button', { name: 'Connect Claude Desktop' })).toBeNull()
  })

  it('leaves a settings file that is not valid JSON alone and says so', async () => {
    renderSection(bridge({ ...READY, configReadable: false }))
    expect(await screen.findByText(/not valid JSON/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Connect Claude Desktop' })).toBeNull()
  })

  it('says why when this build has no hew-cli', async () => {
    renderSection(bridge({ ...READY, cli: false }))
    expect(await screen.findByText(/no hew-cli beside it/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Connect Claude Desktop' })).toBeNull()
  })

  it('reports a write that failed', async () => {
    renderSection(bridge(READY, () => Promise.reject(new Error('write_failed'))))
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Claude Desktop' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not write/)
  })
})

describe('AssistantPanel and Claude Desktop', () => {
  it('shows the block above the API key on the desktop', async () => {
    const createApi = vi.fn()
    render(
      <AssistantPanel scene={null} units="mm" selection={[]} openExternal={vi.fn()} keyStore={memoryKeyStore()} createApi={createApi} claudeDesktop={bridge(READY)} />,
    )
    expect(await screen.findByRole('button', { name: 'Connect Claude Desktop' })).toBeInTheDocument()
    expect(screen.getByText('Claude API key')).toBeInTheDocument()
  })

  it('has no block on the web', async () => {
    render(
      <AssistantPanel scene={null} units="mm" selection={[]} openExternal={vi.fn()} keyStore={memoryKeyStore()} createApi={vi.fn()} claudeDesktop={null} />,
    )
    await waitFor(() => expect(screen.getByText('Claude API key')).toBeInTheDocument())
    expect(screen.queryByText('Use your Claude subscription')).toBeNull()
  })
})
