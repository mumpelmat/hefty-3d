/**
 * The assistant's tools and turn loop against the REAL compiled kernel: the
 * tools read the document over a restricted `app:assistant` connection, and
 * the loop runs scripted model replies (no network) through them.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type Anthropic from '@anthropic-ai/sdk'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene as KernelScene } from '../wasm/pkg/wasm_api.js'
import type { Scene } from '../wasm/loader'
import { parseDispatch } from '../api/dispatchResult'
import {
  DEFAULT_MODEL,
  describeSelection,
  describeUnits,
  runAssistantTurn,
  type AssistantModelApi,
  type TurnListener,
} from './assistantLoop'
import { ASSISTANT_GRANT, AssistantToolHost, queryAdmits } from './assistantTools'

type Message = Anthropic.Beta.Messages.BetaMessage
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam
type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming
type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

function sceneWithBox(): Scene {
  const scene = new KernelScene() as unknown as Scene
  const sketch = scene.begin_sketch_on_plane(0, 0, 0, 0, 0, 1)
  const c: Array<[number, number]> = [[0, 0], [2, 0], [2, 1], [0, 1]]
  for (let i = 0; i < 4; i++) scene.sketch_add_segment(sketch, c[i][0], c[i][1], 0, c[(i + 1) % 4][0], c[(i + 1) % 4][1], 0)
  scene.extrude_region(sketch, Array.from(scene.sketch_regions(sketch))[0], 3)
  return scene
}

function objectCount(scene: Scene): number {
  const frame = call(scene, 'hew.query.scene')
  return JSON.stringify(frame).split('"kind":"object"').length - 1
}

/** One command on a fresh assistant connection, after its hello. */
function call(scene: Scene, method: string): { result?: unknown; error?: unknown } {
  const conn = scene.api_plugin_connection_open(JSON.stringify(ASSISTANT_GRANT))
  const send = (m: string, params: unknown) => {
    const answer = parseDispatch(scene.api_dispatch(conn, JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params })))
    if (answer.kind !== 'reply') throw new Error('no reply')
    return JSON.parse(answer.frame) as { result?: unknown; error?: unknown }
  }
  send('hew.meta.hello', { protocol: 1 })
  send('hew.doc.attach', {})
  const out = send(method, {})
  scene.api_connection_close(conn)
  return out
}

function reply(content: ContentBlock[], stop: Message['stop_reason'], extra: Partial<Message> = {}): Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: DEFAULT_MODEL,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    ...extra,
  } as unknown as Message
}

const toolUse = (id: string, name: string, input: unknown): ContentBlock =>
  ({ type: 'tool_use', id, name, input }) as unknown as ContentBlock
const textBlock = (text: string): ContentBlock => ({ type: 'text', text, citations: null }) as unknown as ContentBlock

/** A model API that answers from a script and records every request. */
function scripted(replies: Array<Message | ((p: CreateParams) => Message)>): AssistantModelApi & { requests: CreateParams[] } {
  const requests: CreateParams[] = []
  return {
    requests,
    create(params) {
      // The loop extends its history in place; keep what was sent.
      requests.push(structuredClone(params))
      const next = replies.shift()
      if (next === undefined) throw new Error('the script ran out')
      return Promise.resolve(typeof next === 'function' ? next(params) : next)
    },
  }
}

function recorder(): TurnListener & { texts: string[]; steps: Array<{ tool: string; isError: boolean }> } {
  const texts: string[] = []
  const steps: Array<{ tool: string; isError: boolean }> = []
  return { texts, steps, text: (t) => texts.push(t), step: (s) => steps.push({ tool: s.tool, isError: s.isError }) }
}

/** Every tool_use in an assistant message is answered in the next message. */
function expectValidHistory(history: MessageParam[]): void {
  for (let i = 0; i < history.length; i++) {
    const m = history[i]
    if (m.role !== 'assistant' || typeof m.content === 'string') continue
    const ids = m.content.filter((b) => b.type === 'tool_use').map((b) => (b as { id: string }).id)
    if (ids.length === 0) continue
    const next = history[i + 1]
    expect(next?.role).toBe('user')
    const answered = (next.content as Array<{ type: string; tool_use_id?: string }>)
      .filter((b) => b.type === 'tool_result')
      .map((b) => b.tool_use_id)
    expect(answered.sort()).toEqual([...ids].sort())
  }
}

describe('the assistant tools, on the real kernel', () => {
  it('describes the scene', () => {
    const host = new AssistantToolHost(() => sceneWithBox())
    const out = host.run('hew_describe_scene', {})
    expect(out.isError).toBe(false)
    expect(JSON.stringify(out.content)).toContain('object')
  })

  it('runs a read-only query', () => {
    const scene = sceneWithBox()
    const host = new AssistantToolHost(() => scene)
    const out = host.run('hew_query', { method: 'hew.history.status', params: {} })
    expect(out.isError).toBe(false)
  })

  it('declines a command that changes the model, before it reaches the kernel', () => {
    const scene = sceneWithBox()
    const before = objectCount(scene)
    const host = new AssistantToolHost(() => scene)
    for (const method of ['hew.object.delete', 'hew.doc.new', 'hew.history.undo', 'hew.library.insert']) {
      expect(queryAdmits(method)).toBe(false)
      const out = host.run('hew_query', { method, params: {} })
      expect(out.isError).toBe(true)
      expect(JSON.stringify(out.content)).toContain('read-only')
    }
    expect(objectCount(scene)).toBe(before)
  })

  it('the connection itself may not change the model', () => {
    const scene = sceneWithBox()
    // A read answers on this connection; a change does not.
    expect(call(scene, 'hew.query.scene').error).toBeUndefined()
    expect(call(scene, 'hew.history.undo').error).toBeDefined()
  })

  it('takes a picture and hands it back as an image', () => {
    const scene = sceneWithBox()
    let pushed = 0
    const host = new AssistantToolHost(
      () => scene,
      () => {
        pushed++
      },
    )
    const out = host.run('hew_snapshot', { width: 64, height: 48 })
    expect(out.isError).toBe(false)
    expect(pushed).toBe(1)
    const blocks = out.content as Array<{ type: string; source?: { media_type: string; data: string } }>
    expect(blocks[0].type).toBe('image')
    expect(blocks[0].source?.media_type).toBe('image/png')
    // The PNG signature, base64.
    expect(blocks[0].source?.data.startsWith('iVBORw0KGgo')).toBe(true)
  })

  it('a named view does not move the camera first', () => {
    const scene = sceneWithBox()
    let pushed = 0
    const host = new AssistantToolHost(
      () => scene,
      () => {
        pushed++
      },
    )
    host.run('hew_snapshot', { view: 'top', width: 32, height: 32 })
    expect(pushed).toBe(0)
  })

  it('lists only commands it can run', () => {
    const host = new AssistantToolHost(() => sceneWithBox())
    const out = host.run('hew_capabilities', {})
    expect(out.isError).toBe(false)
    const { commands } = JSON.parse((out.content as Array<{ text: string }>)[0].text) as { commands: Array<{ name: string }> }
    expect(commands.length).toBeGreaterThan(0)
    for (const c of commands) expect(queryAdmits(c.name) || c.name === 'hew.view.snapshot').toBe(true)
  })

  it('a new document gets its own connection', () => {
    let scene = sceneWithBox()
    const host = new AssistantToolHost(() => scene)
    expect(host.run('hew_describe_scene', {}).isError).toBe(false)
    scene = new KernelScene() as unknown as Scene
    expect(host.run('hew_describe_scene', {}).isError).toBe(false)
    host.close()
    host.close()
  })

  it('answers an unknown tool and a missing document with an error, never a throw', () => {
    expect(new AssistantToolHost(() => sceneWithBox()).run('hew_delete_everything', {}).isError).toBe(true)
    expect(new AssistantToolHost(() => null).run('hew_describe_scene', {}).isError).toBe(true)
  })
})

describe('the assistant turn loop', () => {
  const context = { units: 'millimetres', selection: [] as string[] }

  it('runs the tool calls, returns all results in one message and ends on the answer', async () => {
    const scene = sceneWithBox()
    const api = scripted([
      reply([textBlock('Let me look.'), toolUse('t1', 'hew_describe_scene', {}), toolUse('t2', 'hew_snapshot', { width: 32, height: 32 })], 'tool_use'),
      reply([textBlock('One box, 2 × 1 × 3 m.')], 'end_turn'),
    ])
    const history: MessageParam[] = []
    const listener = recorder()
    const end = await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => scene),
      model: DEFAULT_MODEL,
      history,
      userText: 'What is in the model?',
      context,
      signal: new AbortController().signal,
      listener,
    })
    expect(end).toEqual({ kind: 'answered' })
    expect(listener.texts).toEqual(['Let me look.', 'One box, 2 × 1 × 3 m.'])
    expect(listener.steps).toEqual([
      { tool: 'hew_describe_scene', isError: false },
      { tool: 'hew_snapshot', isError: false },
    ])
    expect(history.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expectValidHistory(history)
    // The second request replays the first reply unchanged.
    const second = api.requests[1]
    expect(second.messages[1].content).toEqual(api.requests.length === 2 ? history[1].content : undefined)
  })

  it('sends the context, the stable settings and the fallback with each request', async () => {
    const api = scripted([reply([textBlock('Hi')], 'end_turn')])
    await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => sceneWithBox()),
      model: DEFAULT_MODEL,
      history: [],
      userText: 'Hello',
      context: { units: describeUnits('mm'), selection: ['object 7'] },
      signal: new AbortController().signal,
      listener: recorder(),
    })
    const req = api.requests[0] as CreateParams & { fallbacks?: unknown; betas?: string[] }
    expect(req.model).toBe(DEFAULT_MODEL)
    expect(req.output_config).toEqual({ effort: 'medium' })
    expect(req.cache_control).toEqual({ type: 'ephemeral' })
    expect(req.fallbacks).toBe('default')
    expect(req.betas).toContain('server-side-fallback-2026-07-01')
    expect(req.tool_choice).toBeUndefined()
    const first = req.messages[0].content as Array<{ text: string }>
    expect(first[0].text).toContain('millimetres')
    expect(first[0].text).toContain('object 7')
    expect(first[1].text).toBe('Hello')
  })

  it('a model without the fallback is sent without it', async () => {
    const api = scripted([reply([textBlock('Hi')], 'end_turn')])
    await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => sceneWithBox()),
      model: 'claude-haiku-5-5',
      history: [],
      userText: 'Hello',
      context,
      signal: new AbortController().signal,
      listener: recorder(),
    })
    expect((api.requests[0] as { fallbacks?: unknown }).fallbacks).toBeUndefined()
  })

  it('reports a declined request with its explanation', async () => {
    const api = scripted([reply([], 'refusal', { stop_details: { type: 'refusal', category: 'cyber', explanation: 'Not this.' } } as Partial<Message>)])
    const end = await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => sceneWithBox()),
      model: DEFAULT_MODEL,
      history: [],
      userText: 'x',
      context,
      signal: new AbortController().signal,
      listener: recorder(),
    })
    expect(end).toEqual({ kind: 'declined', explanation: 'Not this.' })
  })

  it('reports a cut-off answer', async () => {
    const api = scripted([reply([textBlock('Part')], 'max_tokens')])
    const end = await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => sceneWithBox()),
      model: DEFAULT_MODEL,
      history: [],
      userText: 'x',
      context,
      signal: new AbortController().signal,
      listener: recorder(),
    })
    expect(end).toEqual({ kind: 'cut_off' })
  })

  it('a stop during the tool calls still answers every call, so the next turn is valid', async () => {
    const scene = sceneWithBox()
    const controller = new AbortController()
    const tools = new AssistantToolHost(() => scene)
    const stopping = {
      run(name: string, input: unknown) {
        const out = tools.run(name, input)
        controller.abort()
        return out
      },
    }
    const api = scripted([reply([toolUse('a', 'hew_describe_scene', {}), toolUse('b', 'hew_describe_scene', {})], 'tool_use')])
    const history: MessageParam[] = []
    const end = await runAssistantTurn({
      api,
      tools: stopping,
      model: DEFAULT_MODEL,
      history,
      userText: 'x',
      context,
      signal: controller.signal,
      listener: recorder(),
    })
    expect(end).toEqual({ kind: 'cancelled' })
    expectValidHistory(history)
    const results = history[2].content as Array<{ tool_use_id: string; is_error?: boolean }>
    expect(results.find((r) => r.tool_use_id === 'b')?.is_error).toBe(true)
  })

  it('stops after too many rounds of tool calls', async () => {
    const api: AssistantModelApi = {
      create: () => Promise.resolve(reply([toolUse(`t${Math.random()}`, 'hew_describe_scene', {})], 'tool_use')),
    }
    const history: MessageParam[] = []
    const end = await runAssistantTurn({
      api,
      tools: new AssistantToolHost(() => sceneWithBox()),
      model: DEFAULT_MODEL,
      history,
      userText: 'x',
      context,
      signal: new AbortController().signal,
      listener: recorder(),
    })
    expect(end).toEqual({ kind: 'too_many_steps' })
    expectValidHistory(history)
  })
})

describe('the context helpers', () => {
  it('name units and selected nodes', () => {
    expect(describeUnits('arch')).toBe('feet and inches')
    expect(describeSelection([{ kind: 'object', id: 12n }])).toEqual(['object 12'])
    expect(describeSelection([{ kind: 'draft-edge', id: 1n, key: '00000000000000ab', ctx: '{}' }])).toEqual(['draft-edge 00000000000000ab'])
  })
})
