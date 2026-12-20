/**
 * AssistantPanel: connecting with a key, a turn with a scripted model, Stop,
 * and how a failure shows. The model API and the key store are stand-ins;
 * the turn loop and the tools against the kernel are covered in
 * src/assistant/assistantLoop.wasm.test.ts.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type Anthropic from '@anthropic-ai/sdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantPanel } from './AssistantPanel'
import { memoryKeyStore, type KeyStore } from '../assistant/assistantTransport'
import type { ClaudeApi } from '../assistant/claudeClient'

type Message = Anthropic.Beta.Messages.BetaMessage
type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming

function answer(text: string): Message {
  return {
    id: 'msg',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text, citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Message
}

function fakeApi(create: (params: CreateParams, signal: AbortSignal) => Promise<Message>): ClaudeApi & { create: ReturnType<typeof vi.fn> } {
  return {
    create: vi.fn(create),
    listModels: () => Promise.resolve(['claude-opus-5-5', 'claude-sonnet-5-5', 'not-a-claude-model']),
    describeError: (e) => `failed: ${e instanceof Error ? e.message : String(e)}`,
  }
}

function renderPanel(keys: KeyStore, api: ClaudeApi, openExternal = vi.fn()) {
  const createApi = vi.fn(() => Promise.resolve(api))
  render(
    <AssistantPanel
      scene={null}
      units="millimetres"
      selection={['object 3']}
      openExternal={openExternal}
      keyStore={keys}
      createApi={createApi}
      describeError={(e) => Promise.resolve(`connect failed: ${e instanceof Error ? e.message : String(e)}`)}
    />,
  )
  return { createApi, openExternal }
}

async function connect(keys: KeyStore, api: ClaudeApi) {
  const out = renderPanel(keys, api)
  fireEvent.change(await screen.findByPlaceholderText('sk-ant-…'), { target: { value: 'sk-ant-test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await screen.findByRole('log', { name: 'Conversation' })
  return out
}

function send(text: string) {
  const box = screen.getByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

beforeEach(() => {
  localStorage.clear()
})

describe('AssistantPanel', () => {
  it('asks for a key first, with a way to get one', async () => {
    const { openExternal } = renderPanel(memoryKeyStore(), fakeApi(() => Promise.resolve(answer('x'))))
    expect(await screen.findByText('Ask Claude about your model')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled()
    expect(screen.getByText(/gone when you reload/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Get an API key' }))
    expect(openExternal).toHaveBeenCalledWith('https://platform.claude.com/')
  })

  it('connects, offers the Claude models and keeps the key out of the page state', async () => {
    const keys = memoryKeyStore()
    await connect(keys, fakeApi(() => Promise.resolve(answer('x'))))
    const select = screen.getByRole('combobox', { name: 'Model' }) as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5'])
    expect(select.value).toBe('claude-opus-5-5')
    expect(screen.queryByDisplayValue('sk-ant-test')).toBeNull()
  })

  it('connects at once when the key is already held', async () => {
    const keys = memoryKeyStore()
    await keys.set('anthropic', 'sk-ant-held')
    renderPanel(keys, fakeApi(() => Promise.resolve(answer('x'))))
    expect(await screen.findByRole('log', { name: 'Conversation' })).toBeInTheDocument()
  })

  it('shows why a key was not accepted and forgets it', async () => {
    const keys = memoryKeyStore()
    const api = fakeApi(() => Promise.resolve(answer('x')))
    api.listModels = () => Promise.reject(new Error('401'))
    renderPanel(keys, api)
    fireEvent.change(await screen.findByPlaceholderText('sk-ant-…'), { target: { value: 'sk-ant-wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('connect failed: 401')
    expect(await keys.has('anthropic')).toBe(false)
  })

  it('sends a message with the context and shows the answer', async () => {
    const api = fakeApi(() => Promise.resolve(answer('A box, 2 m wide.')))
    await connect(memoryKeyStore(), api)
    send('What is this?')
    expect(await screen.findByText('A box, 2 m wide.')).toBeInTheDocument()
    expect(screen.getByText('What is this?')).toBeInTheDocument()
    const params = api.create.mock.calls[0][0] as CreateParams
    expect(JSON.stringify(params.messages[0])).toContain('millimetres')
    expect(JSON.stringify(params.messages[0])).toContain('object 3')
  })

  it('a Shift+Enter is a new line, not a send', async () => {
    const api = fakeApi(() => Promise.resolve(answer('x')))
    await connect(memoryKeyStore(), api)
    const box = screen.getByRole('textbox', { name: 'Message to Claude' })
    fireEvent.change(box, { target: { value: 'two' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(api.create).not.toHaveBeenCalled()
  })

  it('keys typed in the message never reach the tool shortcuts', async () => {
    await connect(memoryKeyStore(), fakeApi(() => Promise.resolve(answer('x'))))
    const outer = vi.fn()
    document.addEventListener('keydown', outer)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Claude' }), { key: 'l' })
    document.removeEventListener('keydown', outer)
    expect(outer).not.toHaveBeenCalled()
  })

  it('Stop ends a running turn', async () => {
    const api = fakeApi(
      (_params, signal) =>
        new Promise<Message>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    await connect(memoryKeyStore(), api)
    send('Slow question')
    const stop = await screen.findByRole('button', { name: 'Stop' })
    await act(async () => {
      fireEvent.click(stop)
    })
    expect(await screen.findByText('Stopped.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('a failed turn shows the error and the next message starts clean', async () => {
    let calls = 0
    const api = fakeApi(() => (++calls === 1 ? Promise.reject(new Error('overloaded')) : Promise.resolve(answer('Fine now.'))))
    await connect(memoryKeyStore(), api)
    send('First')
    expect(await screen.findByText('failed: overloaded')).toBeInTheDocument()
    send('Second')
    expect(await screen.findByText('Fine now.')).toBeInTheDocument()
    // The failed question is not replayed. (The recorded params share the
    // live history, which has the answer appended by now.)
    const params = api.create.mock.calls[1][0] as CreateParams
    expect(params.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(JSON.stringify(params.messages)).toContain('Second')
    expect(JSON.stringify(params.messages)).not.toContain('First')
  })

  it('remembers the chosen model', async () => {
    await connect(memoryKeyStore(), fakeApi(() => Promise.resolve(answer('x'))))
    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), { target: { value: 'claude-sonnet-5-5' } })
    expect(localStorage.getItem('hew.assistant.model')).toBe('claude-sonnet-5-5')
  })

  it('Disconnect forgets the key and returns to the key form', async () => {
    const keys = memoryKeyStore()
    await connect(keys, fakeApi(() => Promise.resolve(answer('x'))))
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeInTheDocument()
    await waitFor(async () => expect(await keys.has('anthropic')).toBe(false))
  })
})
