/**
 * The Claude client the assistant panel talks through: the official SDK,
 * loaded on first use so the app's start does not carry it.
 *
 * Desktop: the client sends through the shell (`shellFetch`), which holds
 * the key and sets its header; the key the client is built with is a
 * placeholder the shell drops. Web: the browser sends directly with the
 * key from this page's memory (the SDK's browser mode).
 */

import { t } from '@lingui/core/macro'
import type { AssistantModelApi } from './assistantLoop'
import { shellFetch, tauriInvoke, type KeyStore } from './assistantTransport'

type Sdk = typeof import('@anthropic-ai/sdk')

/** The model API, plus the list of models the key may use. */
export interface ClaudeApi extends AssistantModelApi {
  listModels(): Promise<string[]>
  /** A plain sentence for an error the client raised. */
  describeError(e: unknown): string
}

/** Stands in for the key on the desktop, where the shell sets the real one. */
const SHELL_HELD_KEY = 'held-by-the-desktop-shell'

/** Build the client for the key in `keys`. */
export async function createClaudeApi(keys: KeyStore): Promise<ClaudeApi> {
  const sdk: Sdk = await import('@anthropic-ai/sdk')
  const Anthropic = sdk.default
  const client = keys.external
    ? new Anthropic({ apiKey: SHELL_HELD_KEY, fetch: shellFetch(tauriInvoke, 'anthropic'), dangerouslyAllowBrowser: true })
    : new Anthropic({ apiKey: keys.pageKey('anthropic') ?? '', dangerouslyAllowBrowser: true })
  return {
    create: (params, signal) => client.beta.messages.create(params, { signal }),
    async listModels() {
      const ids: string[] = []
      for await (const model of client.models.list({ limit: 100 })) ids.push(model.id)
      return ids
    },
    describeError: (e) => describeClaudeError(sdk, e),
  }
}

/** A plain sentence for any error the assistant met (loads the SDK). */
export async function describeAssistantError(e: unknown): Promise<string> {
  return describeClaudeError(await import('@anthropic-ai/sdk'), e)
}

/** A plain sentence for an SDK error, most specific class first. */
export function describeClaudeError(sdk: Sdk, e: unknown): string {
  const A = sdk.default
  const detail = e instanceof Error ? e.message : String(e)
  if (e instanceof A.AuthenticationError) return t`Claude did not accept the API key. Check it, or enter a new one.`
  if (e instanceof A.PermissionDeniedError) return t`This API key may not use the chosen model.`
  if (e instanceof A.NotFoundError) return t`The chosen model is not available for this API key.`
  if (e instanceof A.RateLimitError) return t`Too many requests right now. Wait a moment and try again.`
  if (e instanceof A.BadRequestError) return t`Claude could not read the request: ${detail}`
  if (e instanceof A.InternalServerError) return t`Claude is busy or unavailable right now. Try again in a moment.`
  if (e instanceof A.APIConnectionError) return t`Hefty could not reach Claude. Check the internet connection.`
  if (e instanceof A.APIError) return t`Claude answered with an error: ${detail}`
  return detail
}
