/**
 * The assistant's tools: the same chunky tools `hew-cli mcp` serves
 * (crates/hew-cli/src/mcp.rs `generate_tools`, docs/agents/HEW_API.md §13),
 * run in-process through `Scene.api_dispatch` on a connection of the
 * assistant's own. This first step is read-only: describe the scene, run
 * a read command, render a snapshot, list the commands.
 *
 * The connection holds a restricted grant (`model.read`, `view`) for the
 * connected app `assistant`, so the dispatcher itself refuses anything
 * else; the read-only list below is the courtesy that says so before
 * dispatch, in words the model can act on.
 */

import type Anthropic from '@anthropic-ai/sdk'
import type { Scene } from '../wasm/loader'
import { parseDispatch } from '../api/dispatchResult'
import { PURE_READ_METHODS } from '../api/pureReads.gen'
import { t } from '@lingui/core/macro'

/* oxlint-disable lingui/no-unlocalized-strings -- tool definitions and tool results are read by the model, English like the API they describe; the summaries the user sees are wrapped in t`` */

type Tool = Anthropic.Beta.Messages.BetaTool
type ToolResultContent = Exclude<Anthropic.Beta.Messages.BetaToolResultBlockParam['content'], string | undefined>

/** The grant of the assistant's connection: read the model, render views. */
export const ASSISTANT_GRANT = { ceiling: 'app', permissions: ['model.read', 'view'], app: 'assistant' } as const

/** The commands `hew_query` runs beyond the registry's pure reads: they
 *  render or report and change no document state. */
const QUERY_EXTRAS: ReadonlySet<string> = new Set(['hew.view.line_drawing', 'hew.history.status'])

/** Whether `hew_query` runs `method`. */
export function queryAdmits(method: string): boolean {
  return (PURE_READ_METHODS.has(method) && !method.startsWith('hew.library.')) || QUERY_EXTRAS.has(method)
}

/** A tool result longer than this is cut, and says so. */
export const RESULT_CHAR_LIMIT = 100_000

const SNAPSHOT_DEFAULT = { width: 768, height: 512 }

export const ASSISTANT_TOOLS: Tool[] = [
  {
    name: 'hew_describe_scene',
    description:
      'What is in the document right now: every object, group, component and sketch, with names, ids, bounding boxes, and whether each solid is watertight. Call this before answering a question about the model.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'hew_query',
    description:
      'Run one read-only command and return its result: hew.query.* (entity, faces, measure, raycast, resolve, scene, …), hew.compute.* (measure, boolean, offset, outline, slice, shells — computed without editing), hew.geo.get, hew.attr.get, hew.doc.health, hew.meta.documents, hew.view.line_drawing, hew.history.status. Use hew_capabilities with names to see a command\'s exact params first.',
    input_schema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'the command, e.g. hew.query.entity' },
        params: { type: 'object', description: "the command's params" },
      },
      required: ['method'],
      additionalProperties: false,
    },
  },
  {
    name: 'hew_snapshot',
    description:
      'Render the document to a picture so you can SEE it. Without a view, it shows what the user is looking at right now.',
    input_schema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['iso', 'front', 'back', 'left', 'right', 'top', 'bottom'] },
        width: { type: 'integer', minimum: 64, maximum: 1536 },
        height: { type: 'integer', minimum: 64, maximum: 1536 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'hew_capabilities',
    description:
      'The commands you can run. Without names: each command with its one-line summary. With names: those commands in full — params, result and the refusals each can answer.',
    input_schema: {
      type: 'object',
      properties: {
        names: { type: 'array', items: { type: 'string' }, description: 'commands to describe in full' },
      },
      additionalProperties: false,
    },
  },
]

/** One tool call's outcome, ready for a `tool_result` block. */
export interface ToolOutcome {
  content: ToolResultContent
  isError: boolean
  /** One line for the panel's step list. */
  summary: string
}

interface CapabilityEntry {
  name: string
  class: string
  summary: string
  [k: string]: unknown
}

function text(t: string): ToolResultContent {
  const cut =
    t.length > RESULT_CHAR_LIMIT
      ? `${t.slice(0, RESULT_CHAR_LIMIT)}\n[result cut here: ${t.length - RESULT_CHAR_LIMIT} more characters; ask for less, e.g. one entity or fewer fields]`
      : t
  return [{ type: 'text', text: cut }]
}

function failed(message: string, summary: string): ToolOutcome {
  return { content: text(message), isError: true, summary }
}

/** Runs the assistant's tools against one scene, on a connection of its own. */
export class AssistantToolHost {
  private conn: number | null = null
  /** The scene `conn` belongs to: a new document needs its own. */
  private connScene: Scene | null = null
  private seq = 0

  constructor(
    private readonly getScene: () => Scene | null,
    /** Called before a snapshot without a view, so it renders what the
     *  user sees (the viewport's camera written into the document). */
    private readonly beforeSnapshot: (scene: Scene) => void = () => {},
  ) {}

  /** Close the connection (the scene changed, or the panel closed). */
  close(): void {
    if (this.conn !== null && this.connScene !== null) {
      try {
        this.connScene.api_connection_close(this.conn)
      } catch {
        /* the old scene is already gone */
      }
    }
    this.conn = null
    this.connScene = null
  }

  /** Dispatch one command; the JSON-RPC response, or a refusal message. */
  private dispatch(method: string, params: unknown): { result?: unknown; error?: { message: string; data?: unknown } } {
    const scene = this.getScene()
    if (scene === null) return { error: { message: 'No document is open.' } }
    if (this.connScene !== scene) this.close()
    if (this.conn === null) {
      const conn = scene.api_plugin_connection_open(JSON.stringify(ASSISTANT_GRANT))
      // A connection answers nothing before its hello and attaching to the
      // open document (HEW_API.md §4), the same two steps the plugin host takes.
      const opening = [
        ['hew.meta.hello', { protocol: 1, client: { name: 'assistant', version: '1' } }],
        ['hew.doc.attach', {}],
      ] as const
      for (const [method, params] of opening) {
        const frame = JSON.stringify({ jsonrpc: '2.0', id: `assistant-${method}`, method, params })
        const answer = parseDispatch(scene.api_dispatch(conn, frame))
        if (answer.kind !== 'reply' || (JSON.parse(answer.frame) as { error?: unknown }).error !== undefined) {
          scene.api_connection_close(conn)
          return { error: { message: 'The document did not accept the assistant connection.' } }
        }
      }
      this.conn = conn
      this.connScene = scene
    }
    const frame = JSON.stringify({ jsonrpc: '2.0', id: `assistant-${++this.seq}`, method, params })
    const answer = parseDispatch(scene.api_dispatch(this.conn, frame))
    if (answer.kind !== 'reply') return { error: { message: `${method} gave no answer here.` } }
    const reply = JSON.parse(answer.frame) as { result?: unknown; error?: { message: string; data?: unknown } }
    return reply
  }

  /** Run tool `name` with `input`. Never throws: a failure is an error result. */
  run(name: string, input: unknown): ToolOutcome {
    const args = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
    try {
      switch (name) {
        case 'hew_describe_scene':
          return this.answer('hew.query.scene', {}, t`Read the scene`)
        case 'hew_query': {
          const method = typeof args.method === 'string' ? args.method : ''
          const shown = method || '?'
          if (!queryAdmits(method)) {
            return failed(
              `hew_query only runs read-only commands, and "${method}" is not one. Changing the model is not available yet: tell the user what you would do instead.`,
              t`Declined: ${shown}`,
            )
          }
          return this.answer(method, args.params ?? {}, method)
        }
        case 'hew_snapshot':
          return this.snapshot(args)
        case 'hew_capabilities':
          return this.capabilities(args)
        default:
          return failed(`There is no tool named "${name}".`, t`Unknown tool: ${name}`)
      }
    } catch (e) {
      return failed(`The tool failed: ${e instanceof Error ? e.message : String(e)}`, t`Failed: ${name}`)
    }
  }

  private answer(method: string, params: unknown, summary: string): ToolOutcome {
    const reply = this.dispatch(method, params)
    if (reply.error !== undefined) return failed(JSON.stringify(reply.error), t`Declined: ${summary}`)
    return { content: text(JSON.stringify(reply.result)), isError: false, summary }
  }

  private snapshot(args: Record<string, unknown>): ToolOutcome {
    const scene = this.getScene()
    const view = typeof args.view === 'string' ? args.view : undefined
    if (scene !== null && view === undefined) this.beforeSnapshot(scene)
    const params: Record<string, unknown> = {
      width: typeof args.width === 'number' ? args.width : SNAPSHOT_DEFAULT.width,
      height: typeof args.height === 'number' ? args.height : SNAPSHOT_DEFAULT.height,
    }
    if (view !== undefined) params.view = view
    const reply = this.dispatch('hew.view.snapshot', params)
    if (reply.error !== undefined) return failed(JSON.stringify(reply.error), t`Picture declined`)
    const result = reply.result as { png_base64?: string; width?: number; height?: number }
    if (typeof result?.png_base64 !== 'string') return failed('The snapshot came back without a picture.', t`Picture empty`)
    return {
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: result.png_base64 } },
        { type: 'text', text: JSON.stringify({ width: result.width, height: result.height, view: view ?? 'current' }) },
      ],
      isError: false,
      summary: view === undefined ? t`Looked at the current view` : t`Looked at the ${view} view`,
    }
  }

  private capabilities(args: Record<string, unknown>): ToolOutcome {
    const reply = this.dispatch('hew.meta.capabilities', {})
    if (reply.error !== undefined) return failed(JSON.stringify(reply.error), t`Command list declined`)
    const all = ((reply.result as { commands?: CapabilityEntry[] })?.commands ?? []).filter(
      (c) => queryAdmits(c.name) || c.name === 'hew.view.snapshot',
    )
    const names = Array.isArray(args.names) ? args.names.filter((n): n is string => typeof n === 'string') : []
    if (names.length === 0) {
      const list = all.map((c) => ({ name: c.name, summary: c.summary }))
      return { content: text(JSON.stringify({ commands: list })), isError: false, summary: t`Read the command list` }
    }
    const joined = names.join(', ')
    const wanted = all.filter((c) => names.includes(c.name))
    const unknown = names.filter((n) => !wanted.some((c) => c.name === n))
    return {
      content: text(JSON.stringify({ commands: wanted, ...(unknown.length > 0 ? { not_available: unknown } : {}) })),
      isError: false,
      summary: t`Read commands: ${joined}`,
    }
  }
}
