/**
 * The Assistant tray section: chat with Claude about the open model.
 *
 * First the user connects with an API key of their own (kept by the desktop
 * shell, or in this tab's memory on the web — see
 * `assistant/assistantTransport.ts`). Then each message runs one assistant
 * turn (`assistant/assistantLoop.ts`) with read-only tools on the live
 * document (`assistant/assistantTools.ts`). The conversation lives in this
 * panel for the session and is never written to the file.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type Anthropic from '@anthropic-ai/sdk'
import type { Scene } from '../wasm/loader'
import { AssistantToolHost } from '../assistant/assistantTools'
import { DEFAULT_MODEL, runAssistantTurn, type TurnContext, type TurnEnd } from '../assistant/assistantLoop'
import { createClaudeApi, describeAssistantError, type ClaudeApi } from '../assistant/claudeClient'
import { inDesktopShell, memoryKeyStore, shellKeyStore, tauriInvoke, type KeyStore } from '../assistant/assistantTransport'
import { shellClaudeDesktop, type ClaudeDesktopBridge } from '../assistant/claudeDesktop'
import { ClaudeDesktopSection } from './ClaudeDesktopSection'

/** Where the user creates an API key. */
export const CLAUDE_CONSOLE_URL = 'https://platform.claude.com/'

/** The chosen model, remembered across sessions (not a secret). */
const MODEL_KEY = 'hew.assistant.model'

let sharedKeyStore: KeyStore | null = null
/** One key store per window: the shell's on the desktop, memory on the web. */
export function assistantKeyStore(): KeyStore {
  sharedKeyStore ??= inDesktopShell() ? shellKeyStore(tauriInvoke) : memoryKeyStore()
  return sharedKeyStore
}

type Entry =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'step'; text: string; isError: boolean }
  | { kind: 'notice'; text: string }

export interface AssistantPanelProps {
  scene: Scene | null
  /** The display unit, e.g. "mm". */
  units: string
  /** One line per selected item. */
  selection: string[]
  /** Writes the viewport's camera into the document before a snapshot
   *  without a view, so the picture shows what the user sees. */
  beforeSnapshot?: (scene: Scene) => void
  /** Opens a URL outside the app. */
  openExternal: (url: string) => void
  /** Overrides for tests. */
  keyStore?: KeyStore
  createApi?: (keys: KeyStore) => Promise<ClaudeApi>
  describeError?: (e: unknown) => Promise<string>
  /** Claude Desktop's settings, through the desktop shell; null on the web,
   *  where a page cannot write them. */
  claudeDesktop?: ClaudeDesktopBridge | null
}

let sharedClaudeDesktop: ClaudeDesktopBridge | null | undefined
function defaultClaudeDesktop(): ClaudeDesktopBridge | null {
  sharedClaudeDesktop ??= inDesktopShell() ? shellClaudeDesktop(tauriInvoke) : null
  return sharedClaudeDesktop
}

const PANEL: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  fontSize: '12px',
  color: 'var(--text-secondary, #ccc)',
  height: '100%',
  minHeight: 0,
}
const INPUT: React.CSSProperties = {
  width: '100%',
  fontSize: '12px',
  fontFamily: 'var(--font-family-ui)',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px',
  padding: '4px 6px',
  boxSizing: 'border-box',
}
const BUTTON: React.CSSProperties = {
  fontSize: '12px',
  fontFamily: 'var(--font-family-ui)',
  background: 'var(--surface-input, #444)',
  color: 'var(--text-primary, #eee)',
  border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px',
  padding: '3px 10px',
  cursor: 'pointer',
}
const PRIMARY: React.CSSProperties = { ...BUTTON, background: 'var(--accent-base)', borderColor: 'var(--accent-border)', color: '#fff' }
const FAINT: React.CSSProperties = { color: 'var(--text-faint)', fontSize: '11px', lineHeight: 1.4 }

function storedModel(): string {
  try {
    return localStorage.getItem(MODEL_KEY) ?? DEFAULT_MODEL
  } catch {
    return DEFAULT_MODEL
  }
}

export function AssistantPanel({
  scene,
  units,
  selection,
  beforeSnapshot,
  openExternal,
  keyStore: keyStoreOverride,
  createApi = createClaudeApi,
  describeError = describeAssistantError,
  claudeDesktop = defaultClaudeDesktop(),
}: AssistantPanelProps) {
  const { t } = useLingui()
  const keys = keyStoreOverride ?? assistantKeyStore()
  const [api, setApi] = useState<ClaudeApi | null>(null)
  const [checking, setChecking] = useState(true)
  const [keyDraft, setKeyDraft] = useState('')
  const [connectError, setConnectError] = useState<string | null>(null)
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState(storedModel)
  const [entries, setEntries] = useState<Entry[]>([])
  const [draft, setDraft] = useState('')
  const [running, setRunning] = useState(false)
  const history = useRef<Anthropic.Beta.Messages.BetaMessageParam[]>([])
  const abort = useRef<AbortController | null>(null)
  const listEnd = useRef<HTMLDivElement>(null)

  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const snapshotRef = useRef(beforeSnapshot)
  snapshotRef.current = beforeSnapshot
  const tools = useMemo(
    () => new AssistantToolHost(() => sceneRef.current, (s) => snapshotRef.current?.(s)),
    [],
  )
  // A new document is a new scene: its connection starts over.
  useEffect(() => () => tools.close(), [scene, tools])

  const adopt = useCallback(async (): Promise<void> => {
    const client = await createApi(keys)
    // Listing the models checks the key too.
    const ids = (await client.listModels()).filter((id) => id.startsWith('claude-'))
    setModels(ids)
    setModel((m) => (ids.includes(m) ? m : ids.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : (ids[0] ?? DEFAULT_MODEL)))
    setApi(client)
  }, [createApi, keys])

  // A key the shell already holds (another panel, an earlier open) connects at once.
  useEffect(() => {
    let live = true
    void keys
      .has('anthropic')
      .then(async (has) => {
        if (has && live) await adopt()
      })
      .catch(() => {
        /* the user connects again */
      })
      .finally(() => {
        if (live) setChecking(false)
      })
    return () => {
      live = false
    }
  }, [keys, adopt])

  useEffect(() => {
    listEnd.current?.scrollIntoView?.({ block: 'end' })
  }, [entries])

  const connect = async () => {
    setConnectError(null)
    setChecking(true)
    try {
      await keys.set('anthropic', keyDraft)
      await adopt()
      setKeyDraft('')
    } catch (e) {
      await keys.forget('anthropic').catch(() => {})
      setConnectError(
        e instanceof Error && e.name === 'AssistantShellError'
          ? t`That does not look like an API key.`
          : await describeError(e),
      )
    } finally {
      setChecking(false)
    }
  }

  const disconnect = async () => {
    abort.current?.abort()
    await keys.forget('anthropic').catch(() => {})
    setApi(null)
    setModels([])
  }

  const chooseModel = (id: string) => {
    setModel(id)
    try {
      localStorage.setItem(MODEL_KEY, id)
    } catch {
      /* not remembered */
    }
  }

  const endNotice = (end: TurnEnd): string | null => {
    switch (end.kind) {
      case 'answered':
        return null
      case 'cancelled':
        return t`Stopped.`
      case 'declined': {
        const why = end.explanation ?? ''
        return why === '' ? t`Claude declined to answer this.` : t`Claude declined to answer this: ${why}`
      }
      case 'cut_off':
        return t`The answer was cut off because it got too long.`
      case 'too_many_steps':
        return t`Claude took too many steps and was stopped. Ask again, more narrowly.`
    }
  }

  const send = async () => {
    const text = draft.trim()
    if (text === '' || api === null || running) return
    setDraft('')
    setEntries((e) => [...e, { kind: 'user', text }])
    setRunning(true)
    const controller = new AbortController()
    abort.current = controller
    const context: TurnContext = { units, selection }
    const mark = history.current.length
    try {
      const end = await runAssistantTurn({
        api,
        tools,
        model,
        history: history.current,
        userText: text,
        context,
        signal: controller.signal,
        listener: {
          text: (answer) => setEntries((e) => [...e, { kind: 'assistant', text: answer }]),
          step: (step) => setEntries((e) => [...e, { kind: 'step', text: step.summary, isError: step.isError }]),
        },
      })
      const notice = endNotice(end)
      if (notice !== null) setEntries((e) => [...e, { kind: 'notice', text: notice }])
    } catch (e) {
      // The failed turn leaves the history as it was before it, so the
      // next message starts from a valid conversation.
      history.current.length = mark
      setEntries((list) => [...list, { kind: 'notice', text: api.describeError(e) }])
    } finally {
      setRunning(false)
      abort.current = null
    }
  }

  const newConversation = () => {
    abort.current?.abort()
    history.current = []
    setEntries([])
  }

  if (checking && api === null) {
    return (
      <div style={PANEL}>
        <span style={FAINT}>
          <Trans>Connecting…</Trans>
        </span>
      </div>
    )
  }

  if (api === null) {
    return (
      <div style={PANEL}>
        {claudeDesktop !== null && (
          <ClaudeDesktopSection
            bridge={claudeDesktop}
            openExternal={openExternal}
            buttonStyle={BUTTON}
            primaryStyle={PRIMARY}
            faintStyle={FAINT}
          />
        )}
        <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          <Trans>Ask Claude about your model</Trans>
        </div>
        <div style={FAINT}>
          <Trans>
            Claude can describe what is in the model, measure it and look at it. Connect with an API key from your
            Anthropic account; Anthropic bills its use to that account.
          </Trans>
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span>
            <Trans>Claude API key</Trans>
          </span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            onKeyDown={(e) => {
              // Keys typed here belong to the key, never to a tool shortcut.
              e.stopPropagation()
              if (e.key === 'Enter' && keyDraft.trim() !== '') void connect()
            }}
            style={INPUT}
            // oxlint-disable-next-line lingui/no-unlocalized-strings -- the key's own prefix, not copy
            placeholder="sk-ant-…"
          />
        </label>
        {connectError !== null && (
          <div role="alert" style={{ color: 'var(--status-leaky)' }}>
            {connectError}
          </div>
        )}
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <button type="button" style={PRIMARY} disabled={keyDraft.trim() === ''} onClick={() => void connect()}>
            <Trans>Connect</Trans>
          </button>
          <button type="button" style={{ ...BUTTON, border: 'none', background: 'none', textDecoration: 'underline' }} onClick={() => openExternal(CLAUDE_CONSOLE_URL)}>
            <Trans>Get an API key</Trans>
          </button>
        </div>
        <div style={FAINT}>
          {keys.external ? (
            <Trans>Hefty keeps the key for this session only and never shows it again.</Trans>
          ) : (
            <Trans>The key stays in this tab only and is gone when you reload.</Trans>
          )}{' '}
          <Trans>
            Your questions, a description of the model and pictures of it go to Anthropic to be answered. Nothing is sent
            until you ask.
          </Trans>
        </div>
      </div>
    )
  }

  return (
    <div style={PANEL}>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <select
          aria-label={t`Model`}
          value={model}
          onChange={(e) => chooseModel(e.target.value)}
          style={{ ...INPUT, flex: 1, width: 'auto' }}
          disabled={running}
        >
          {(models.includes(model) ? models : [model, ...models]).map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        <button type="button" style={BUTTON} onClick={newConversation} disabled={entries.length === 0}>
          <Trans>New</Trans>
        </button>
        <button type="button" style={BUTTON} onClick={() => void disconnect()} title={t`Forget the API key`}>
          <Trans>Disconnect</Trans>
        </button>
      </div>
      <div
        role="log"
        aria-label={t`Conversation`}
        aria-live="polite"
        style={{ flex: 1, minHeight: '120px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}
      >
        {entries.length === 0 && (
          <div style={FAINT}>
            <Trans>Ask about the open model, for example “What is in this model?” or “How big is the selected part?”</Trans>
          </div>
        )}
        {entries.map((entry, i) => {
          switch (entry.kind) {
            case 'user':
              return (
                <div key={i} style={{ alignSelf: 'flex-end', maxWidth: '90%', background: 'var(--surface-input, #444)', color: 'var(--text-primary)', borderRadius: '6px', padding: '4px 8px', whiteSpace: 'pre-wrap' }}>
                  {entry.text}
                </div>
              )
            case 'assistant':
              return (
                <div key={i} style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>
                  {entry.text}
                </div>
              )
            case 'step':
              return (
                <div key={i} style={{ ...FAINT, color: entry.isError ? 'var(--status-leaky)' : 'var(--text-faint)' }}>
                  {entry.isError ? '⚠ ' : '· '}
                  {entry.text}
                </div>
              )
            case 'notice':
              return (
                <div key={i} role="status" style={{ ...FAINT, fontStyle: 'italic' }}>
                  {entry.text}
                </div>
              )
          }
        })}
        <div ref={listEnd} />
      </div>
      <textarea
        aria-label={t`Message to Claude`}
        rows={3}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Keys typed here belong to the message, never to a tool shortcut.
          e.stopPropagation()
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void send()
          }
        }}
        placeholder={t`Ask about the model… (Enter sends, Shift+Enter for a new line)`}
        style={{ ...INPUT, resize: 'vertical' }}
      />
      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
        {running ? (
          <button type="button" style={BUTTON} onClick={() => abort.current?.abort()}>
            <Trans>Stop</Trans>
          </button>
        ) : (
          <button type="button" style={PRIMARY} onClick={() => void send()} disabled={draft.trim() === ''}>
            <Trans>Send</Trans>
          </button>
        )}
      </div>
    </div>
  )
}
