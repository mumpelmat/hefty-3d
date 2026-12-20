import { describe, expect, it } from 'vitest'
import { AssistantShellError, memoryKeyStore, shellFetch, shellKeyStore, type TauriInvoke } from './assistantTransport'

const API = 'https://api.anthropic.com/v1/messages'

function fakeShell(answer: (command: string, args: Record<string, unknown>) => unknown): TauriInvoke & { calls: Array<[string, Record<string, unknown>]> } {
  const calls: Array<[string, Record<string, unknown>]> = []
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push([command, args ?? {}])
    return answer(command, args ?? {})
  }) as TauriInvoke & { calls: typeof calls }
  invoke.calls = calls
  return invoke
}

describe('shellFetch', () => {
  it('sends a request through the shell, path and headers, without a key', async () => {
    const shell = fakeShell(() => ({ status: 200, headers: [['content-type', 'application/json']], body: '{"ok":true}' }))
    const res = await shellFetch(shell, 'anthropic')(API + '?beta=true', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: '{"a":1}',
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const [command, args] = shell.calls[0]
    expect(command).toBe('assistant_fetch')
    expect(args).toMatchObject({ provider: 'anthropic', method: 'POST', path: '/v1/messages?beta=true', body: '{"a":1}' })
    expect(JSON.stringify(args.headers)).not.toContain('x-api-key')
  })

  it('refuses any other origin before asking the shell', async () => {
    const shell = fakeShell(() => ({ status: 200, headers: [], body: '' }))
    await expect(shellFetch(shell, 'anthropic')('https://example.com/v1/messages')).rejects.toThrow(TypeError)
    expect(shell.calls).toHaveLength(0)
  })

  it('answers a missing key as the provider would, with a 401', async () => {
    const shell = fakeShell(() => {
      throw { error: 'no_key' }
    })
    const res = await shellFetch(shell, 'anthropic')(API, { method: 'POST', body: '{}' })
    expect(res.status).toBe(401)
    expect(((await res.json()) as { error: { type: string } }).error.type).toBe('authentication_error')
  })

  it('turns a network failure into a connection error', async () => {
    const shell = fakeShell(() => {
      throw { error: 'timeout' }
    })
    await expect(shellFetch(shell, 'anthropic')(API)).rejects.toThrow(TypeError)
  })

  it('stops waiting when the request is cancelled', async () => {
    const shell = fakeShell(() => new Promise(() => {}))
    const controller = new AbortController()
    const pending = shellFetch(shell, 'anthropic')(API, { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not ask the shell for an already-cancelled request', async () => {
    const shell = fakeShell(() => ({ status: 200, headers: [], body: '' }))
    const controller = new AbortController()
    controller.abort()
    await expect(shellFetch(shell, 'anthropic')(API, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(shell.calls).toHaveLength(0)
  })
})

describe('key stores', () => {
  it('the shell store hands the key to the shell and keeps none in the page', async () => {
    const shell = fakeShell((command) => (command === 'assistant_has_key' ? true : null))
    const store = shellKeyStore(shell)
    await store.set('anthropic', 'sk-ant-xyz')
    expect(shell.calls[0]).toEqual(['assistant_set_key', { provider: 'anthropic', key: 'sk-ant-xyz' }])
    expect(await store.has('anthropic')).toBe(true)
    expect(store.pageKey('anthropic')).toBeNull()
    expect(store.external).toBe(true)
  })

  it('the shell store reports a refused key by its code', async () => {
    const store = shellKeyStore(
      fakeShell(() => {
        throw { error: 'bad_key' }
      }),
    )
    await expect(store.set('anthropic', 'x')).rejects.toEqual(new AssistantShellError('bad_key'))
  })

  it('the memory store keeps a trimmed key until it is forgotten', async () => {
    const store = memoryKeyStore()
    await expect(store.set('anthropic', 'two words')).rejects.toBeInstanceOf(AssistantShellError)
    await store.set('anthropic', '  sk-ant-abc \n')
    expect(store.pageKey('anthropic')).toBe('sk-ant-abc')
    await store.forget('anthropic')
    expect(await store.has('anthropic')).toBe(false)
  })
})
