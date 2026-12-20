/**
 * The assistant panel's "Connect Claude Desktop" button: the desktop
 * shell writes Hew's MCP entry into Claude Desktop's settings
 * (`shells/tauri/src-tauri/src/claude_desktop.rs`), so a person drives Hew
 * from Claude Desktop with their Claude subscription and no API key.
 * Desktop only: a browser page cannot write that file.
 */

import type { TauriInvoke } from './assistantTransport'

export interface ClaudeDesktopStatus {
  /** Claude Desktop's settings folder exists. */
  installed: boolean
  /** `hew-cli` ships beside this app. */
  cli: boolean
  /** Claude Desktop's settings file is absent or valid JSON. */
  configReadable: boolean
  /** Hew is already in it. */
  connected: boolean
}

export interface ClaudeDesktopBridge {
  status(): Promise<ClaudeDesktopStatus>
  connect(): Promise<ClaudeDesktopStatus>
  disconnect(): Promise<ClaudeDesktopStatus>
}

/** Where to get Claude Desktop. */
export const CLAUDE_DESKTOP_DOWNLOAD_URL = 'https://claude.ai/download'

/** The bridge over the shell's commands. */
export function shellClaudeDesktop(invoke: TauriInvoke): ClaudeDesktopBridge {
  return {
    status: async () => (await invoke('claude_desktop_status')) as ClaudeDesktopStatus,
    connect: async () => (await invoke('claude_desktop_connect')) as ClaudeDesktopStatus,
    disconnect: async () => (await invoke('claude_desktop_disconnect')) as ClaudeDesktopStatus,
  }
}

/** Whether the button can do its work now: anything else shows why not
 *  instead of a button that would fail. */
export function canConnect(s: ClaudeDesktopStatus): boolean {
  return s.installed && s.cli && s.configReadable
}
