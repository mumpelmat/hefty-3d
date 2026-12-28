/**
 * One assistant turn: the user's message, then the model's replies and tool
 * calls until it answers. A manual loop (not the SDK's tool runner) because
 * the panel shows each step as it happens, can stop the turn at any point,
 * and will ask before changing the model in a later step.
 *
 * The model API is injected (`AssistantModelApi`), so tests drive the loop
 * with scripted replies against the real kernel.
 */

import type Anthropic from '@anthropic-ai/sdk'
import type { NodeRef } from '../panels/nodeModel'
import type { LengthFormat } from '../units/lengthFormat'
import { ASSISTANT_TOOLS, type ToolOutcome } from './assistantTools'

/* oxlint-disable lingui/no-unlocalized-strings -- the system prompt, context line and request settings are read by the model and the API, never shown */

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam
type Message = Anthropic.Beta.Messages.BetaMessage
type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming
type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock
type ToolResultBlock = Anthropic.Beta.Messages.BetaToolResultBlockParam

/** Sends one request; the SDK client in the app, a script in tests. */
export interface AssistantModelApi {
  create(params: CreateParams, signal: AbortSignal): Promise<Message>
}

/** Runs one tool call. */
export interface AssistantToolRunner {
  run(name: string, input: unknown): ToolOutcome
}

/** What the panel hears while a turn runs. */
export interface TurnListener {
  /** A piece of the model's answer. */
  text(text: string): void
  /** A tool call finished. */
  step(step: { tool: string; summary: string; isError: boolean }): void
}

/** How a turn ended. */
export type TurnEnd =
  | { kind: 'answered' }
  | { kind: 'cancelled' }
  | { kind: 'declined'; explanation: string | null }
  | { kind: 'cut_off' }
  | { kind: 'too_many_steps' }

/** The model the panel starts with. */
export const DEFAULT_MODEL = 'claude-opus-5-5'

/** A model reply is capped here; the panel's answers are short. */
export const MAX_TOKENS = 16_000

/** A turn stops after this many rounds of tool calls. */
export const MAX_TOOL_ROUNDS = 25

/** Models that take the server-side fallback on a declined request. */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
])

/** The system prompt: stable, so it caches across turns. */
export const SYSTEM_PROMPT = `You are the assistant built into Hefty, a 3D modeler for solid models (SketchUp's way of drawing, with every closed shape a watertight solid).
You can look at the user's open document with your tools: describe the scene, run read-only queries and measurements, and render pictures of it. You cannot change the model yet; when the user asks for a change, say exactly what you would do (which objects, which sizes) so they can do it themselves.
Before answering a question about the model, look: describe the scene or query what you need, and take a snapshot when the shape matters. Lengths in tool results are in metres; answer in the user's units, which each message names.
Answer in the language the user writes in. Be brief: a few sentences, or a short list.`

/** The context line sent with each message: units and what is selected. */
export interface TurnContext {
  /** The document's display unit, e.g. "millimetres". */
  units: string
  /** One line per selected item, e.g. `object 12`. */
  selection: string[]
}

/** The model-facing name of a display format. */
const UNIT_NAMES: Record<LengthFormat, string> = {
  m: 'metres',
  cm: 'centimetres',
  mm: 'millimetres',
  arch: 'feet and inches',
  frac_in: 'inches (fractions)',
  dec_in: 'inches (decimals)',
}

export function describeUnits(format: LengthFormat): string {
  return UNIT_NAMES[format]
}

/** One context line per selected node: its kind and id, which the read
 *  queries take. Drafts carry their unit key. */
export function describeSelection(nodes: readonly NodeRef[]): string[] {
  return nodes.map((n) => (n.key !== undefined ? `${n.kind} ${n.key}` : `${n.kind} ${n.id}`))
}

function contextText(context: TurnContext): string {
  const selection = context.selection.length === 0 ? 'nothing' : context.selection.join('; ')
  return `<context>Display units: ${context.units}. Selected: ${selection}.</context>`
}

function requestFor(model: string, messages: MessageParam[]): CreateParams {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    tools: ASSISTANT_TOOLS,
    messages,
    output_config: { effort: 'medium' },
    // Caches the stable prefix (tools, system, earlier turns).
    cache_control: { type: 'ephemeral' },
    ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  }
}

/**
 * Run one turn. `history` is the conversation so far and is extended in
 * place with this turn's messages: the full content of every reply is kept
 * as the API returned it, so the next turn replays it unchanged.
 */
export async function runAssistantTurn(opts: {
  api: AssistantModelApi
  tools: AssistantToolRunner
  model: string
  history: MessageParam[]
  userText: string
  context: TurnContext
  signal: AbortSignal
  listener: TurnListener
}): Promise<TurnEnd> {
  const { api, tools, model, history, signal, listener } = opts
  history.push({
    role: 'user',
    content: [
      { type: 'text', text: contextText(opts.context) },
      { type: 'text', text: opts.userText },
    ],
  })

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) return { kind: 'cancelled' }
    let reply: Message
    try {
      reply = await api.create(requestFor(model, history), signal)
    } catch (e) {
      if (signal.aborted) return { kind: 'cancelled' }
      throw e
    }
    history.push({ role: 'assistant', content: reply.content })
    for (const block of reply.content) {
      if (block.type === 'text' && block.text !== '') listener.text(block.text)
    }

    switch (reply.stop_reason) {
      case 'refusal':
        return { kind: 'declined', explanation: reply.stop_details?.type === 'refusal' ? reply.stop_details.explanation : null }
      case 'max_tokens':
      case 'model_context_window_exceeded':
        return { kind: 'cut_off' }
      case 'pause_turn':
        continue
      case 'tool_use':
        break
      default:
        return { kind: 'answered' }
    }

    // Every tool call of the reply answers in ONE user message, the
    // failed ones as error results; a cancelled turn still answers each
    // call, so the history stays valid for the next turn.
    const calls = reply.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')
    const results: ToolResultBlock[] = []
    for (const call of calls) {
      if (signal.aborted) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: 'Cancelled by the user.', is_error: true })
        continue
      }
      const outcome = tools.run(call.name, call.input)
      listener.step({ tool: call.name, summary: outcome.summary, isError: outcome.isError })
      results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        content: outcome.content,
        ...(outcome.isError ? { is_error: true } : {}),
      })
    }
    history.push({ role: 'user', content: results })
    if (signal.aborted) return { kind: 'cancelled' }
  }
  return { kind: 'too_many_steps' }
}
