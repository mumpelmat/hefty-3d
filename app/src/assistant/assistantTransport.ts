/**
 * How the assistant reaches its model provider, and where the API key lives.
 *
 * Desktop: the webview has no network (docs/dev/DEVELOPMENT.md, Library
 * sources). The key goes to the shell once (`assistant_set_key`) and stays
 * there for the session; every request goes through `assistant_fetch`
 * (shells/tauri/src-tauri/src/assistant.rs), which sends only to the
 * provider's fixed origin and sets the key header itself. `shellFetch`
 * below is the `fetch` the SDK client is given there.
 *
 * Web: the browser's own fetch, the key kept in this module's memory only
 * (gone on reload), never in storage.
 */

/* oxlint-disable lingui/no-unlocalized-strings -- provider error bodies and transport errors go to the SDK, which the panel turns into localized messages */

/** The providers the panel offers. Only Claude for now. */
export type AssistantProvider = 'anthropic'

/** The provider's API origin; the only place the assistant sends to. */
export const PROVIDER_ORIGIN: Record<AssistantProvider, string> = {
  anthropic: 'https://api.anthropic.com',
}

export type TauriInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

/** Where keys live: the desktop shell, or this page's memory. */
export interface KeyStore {
  /** Whether the key is kept outside the page (the desktop shell). */
  readonly external: boolean
  set(provider: AssistantProvider, key: string): Promise<void>
  forget(provider: AssistantProvider): Promise<void>
  has(provider: AssistantProvider): Promise<boolean>
  /** The key itself, for a client that sends it from the page (web only). */
  pageKey(provider: AssistantProvider): string | null
}

/** A key error the shell reports, as `{error: code}`. */
export class AssistantShellError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'AssistantShellError'
  }
}

function shellCode(thrown: unknown): string {
  if (typeof thrown === 'object' && thrown !== null && typeof (thrown as { error?: unknown }).error === 'string') {
    return (thrown as { error: string }).error
  }
  return 'network'
}

/** The desktop key store: the shell keeps the key. */
export function shellKeyStore(invoke: TauriInvoke): KeyStore {
  return {
    external: true,
    async set(provider, key) {
      try {
        await invoke('assistant_set_key', { provider, key })
      } catch (e) {
        throw new AssistantShellError(shellCode(e))
      }
    },
    async forget(provider) {
      await invoke('assistant_forget_key', { provider })
    },
    async has(provider) {
      return (await invoke('assistant_has_key', { provider })) === true
    },
    pageKey: () => null,
  }
}

/** The web key store: this page's memory, for the session. */
export function memoryKeyStore(): KeyStore {
  const keys = new Map<AssistantProvider, string>()
  return {
    external: false,
    async set(provider, key) {
      const trimmed = key.trim()
      if (trimmed === '' || /\s/.test(trimmed)) throw new AssistantShellError('bad_key')
      keys.set(provider, trimmed)
    },
    async forget(provider) {
      keys.delete(provider)
    },
    async has(provider) {
      return keys.has(provider)
    },
    pageKey: (provider) => keys.get(provider) ?? null,
  }
}

interface ShellResponse {
  status: number
  headers: [string, string][]
  body: string
}

/** The provider's error body for `type`, so the SDK raises its typed error. */
function errorResponse(status: number, type: string, message: string): Response {
  return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function abortError(): DOMException {
  return new DOMException('The request was cancelled.', 'AbortError')
}

/**
 * The `fetch` the SDK client uses on the desktop: every request goes
 * through the shell's `assistant_fetch` for `provider`. Anything not aimed
 * at the provider's origin is refused here, before the shell is asked.
 * A missing key answers as the provider would (401), so the SDK raises its
 * authentication error rather than retrying.
 */
export function shellFetch(invoke: TauriInvoke, provider: AssistantProvider): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.origin !== PROVIDER_ORIGIN[provider]) throw new TypeError('The assistant only talks to its provider.')
    const signal = init?.signal ?? undefined
    if (signal?.aborted) throw abortError()
    const headers = [...new Headers(init?.headers).entries()]
    const raw = init?.body
    const body = raw == null ? null : typeof raw === 'string' ? raw : await new Response(raw as BodyInit).text()
    const call = invoke('assistant_fetch', {
      provider,
      method: init?.method ?? 'GET',
      path: url.pathname + url.search,
      headers,
      body,
    }) as Promise<ShellResponse>
    let reply: ShellResponse
    try {
      reply = await new Promise<ShellResponse>((resolve, reject) => {
        const onAbort = () => reject(abortError())
        signal?.addEventListener('abort', onAbort, { once: true })
        call.then(resolve, reject).finally(() => signal?.removeEventListener('abort', onAbort))
      })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e
      const code = shellCode(e)
      if (code === 'no_key') return errorResponse(401, 'authentication_error', 'No API key is set.')
      // A network failure: the SDK treats a thrown TypeError as a
      // connection error and retries it.
      throw new TypeError(`The assistant could not reach its provider (${code}).`)
    }
    return new Response(reply.body, { status: reply.status, headers: reply.headers })
  }
}

/** Whether this page runs in the desktop shell. */
export function inDesktopShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** The shell's `invoke`, loaded on first use. */
export const tauriInvoke: TauriInvoke = async (command, args) => {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke(command, args)
}
