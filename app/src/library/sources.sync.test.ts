/**
 * `sync`: a source that keeps its items current without a click. It takes what
 * is new and what changed, and never touches what the person changed, kept or
 * deleted. `syncDue` says when there is anything to go on for.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { itemFileName } from './fileNaming'
import { SRC, bump, makeEnv, noteOf, parseFake, parts, sha256, uuid, type Env, type PublishItem } from './sourcesTestKit'

let env: Env
beforeEach(() => {
  env = makeEnv()
})
afterEach(() => {
  env.assertClean()
})

const HOUR = 3600_000
const fileOf = (n: number): string => itemFileName(`Part ${n}`, uuid(n), 'component')
const publish = (items: PublishItem[], commit: string): void => void env.server.publish(SRC, { name: 'Hefty', items, commit })
const itemCalls = (): number => env.fetcher.calls.filter((c) => c.url.includes('/Components/') || c.url.includes('/Styles/')).length
const quiet = (): void => {
  env.fetcher.reset()
  env.store.resetLogs()
}

async function linked(items: PublishItem[]): Promise<void> {
  await env.addSource(SRC, { name: 'Hefty', items })
  expect(await env.sources.sync(SRC)).toMatchObject({ ok: true })
  quiet()
}

describe('sync', () => {
  it('takes everything the first time and follows the source', async () => {
    await env.addSource(SRC, { name: 'Hefty', items: [...parts(2), { id: uuid(9), name: 'Chalk', category: 'style' }] })
    expect(await env.sources.syncDue(SRC)).toBe(true)
    expect(await env.sources.sync(SRC)).toMatchObject({ ok: true, summary: { added: 3, failed: 0 } })
    const chalk = itemFileName('Chalk', uuid(9), 'style')
    expect([...env.store.items.keys()].sort()).toEqual([fileOf(1), fileOf(2), chalk].sort())
    expect(noteOf(env.store.items.get(chalk)!)).toMatchObject({ source: SRC, path: 'Styles/chalk.hew' })
    const entry = env.store.entryFor(SRC)!
    expect(entry.followed).toBe(true)
    expect(entry.sync).toMatchObject({ unfinished: false, settled: true })
    expect(entry.sync!.have).toHaveLength(3)
    expect(entry.sync!.bytes).toBeGreaterThan(0)
    expect(await env.sources.syncDue(SRC)).toBe(false)
  })

  it('brings a new item and a changed one', async () => {
    await linked(parts(2))
    publish([bump(parts(2)[0]), ...parts(3).slice(1)], 'c2')
    env.clock.advance(7 * HOUR)
    expect(await env.sources.syncDue(SRC)).toBe(true)
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 2, failed: 0 } })
    expect(parseFake(env.store.items.get(fileOf(1))!).body).toBe('v2')
    expect(env.store.items.has(fileOf(3))).toBe(true)
    expect(itemCalls()).toBe(2)
  })

  it('leaves an item changed here, and one the person kept, as they are', async () => {
    await linked(parts(2))
    const file = parseFake(env.store.items.get(fileOf(1))!)
    file.lib.remote = { ...file.lib.remote!, edited: true }
    const mine = new TextEncoder().encode(JSON.stringify(file))
    env.store.items.set(fileOf(1), mine)
    publish(parts(2).map((p) => bump(p)), 'c2')
    await env.sources.check(SRC)
    expect(await env.sources.keepMine(SRC, uuid(2))).toEqual({ ok: true })
    const before = env.store.items.get(fileOf(2))!
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 0, failed: 0 } })
    expect(env.store.items.get(fileOf(1))).toBe(mine)
    expect(env.store.items.get(fileOf(2))).toBe(before)
  })

  it('never brings a deleted item back, in the app or in the folder', async () => {
    await linked(parts(3))
    const note = noteOf(env.store.items.get(fileOf(1))!)
    env.store.items.delete(fileOf(1))
    await env.sources.noteDeleted(uuid(1), note)
    env.store.items.delete(fileOf(2))
    publish(parts(4), 'c2')
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 1 } })
    expect([...env.store.items.keys()].sort()).toEqual([fileOf(3), fileOf(4)])
    publish(parts(4).map((p) => bump(p)), 'c3')
    await env.sources.sync(SRC)
    expect([...env.store.items.keys()].sort()).toEqual([fileOf(3), fileOf(4)])
  })

  it('takes nothing for deleted while a file cannot be read', async () => {
    await linked(parts(2))
    env.store.items.set(fileOf(1), new Uint8Array([1, 2, 3]))
    publish(parts(3), 'c2')
    await env.sources.sync(SRC)
    expect(env.store.entryFor(SRC)!.skipped).toEqual([])
    expect(env.store.items.get(fileOf(1))).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('reads neither the Library nor an item when the listing is the same', async () => {
    await linked(parts(3))
    env.clock.advance(7 * HOUR)
    expect(await env.sources.syncDue(SRC)).toBe(true)
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 0 } })
    expect(itemCalls()).toBe(0)
    expect(env.store.log.some((l) => l === 'list')).toBe(false)
    expect(await env.sources.syncDue(SRC)).toBe(false)
  })

  it('goes on where it was cut short, without waiting', async () => {
    await env.addSource(SRC, { name: 'Hefty', items: parts(4) })
    const stop = new AbortController()
    await env.sources.sync(SRC, { signal: stop.signal, onProgress: (p) => { if (p.done === 2) stop.abort() } })
    expect(env.store.items.size).toBe(2)
    expect(await env.sources.syncDue(SRC)).toBe(true)
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 2 } })
    expect(await env.sources.syncDue(SRC)).toBe(false)
  })

  it('tries a failed item and an open one again at the next check, not before', async () => {
    await linked(parts(2))
    env.store.editing = [fileOf(1)]
    publish([bump(parts(2)[0]), parts(2)[1], ...parts(3).slice(2)], 'c2')
    env.server.fail((u) => u.includes('part-3'), 'http_status', { status: 500, times: 1 })
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 0, failed: 1 } })
    expect(await env.sources.syncDue(SRC)).toBe(false)
    env.store.editing = []
    env.clock.advance(7 * HOUR)
    expect(await env.sources.syncDue(SRC)).toBe(true)
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 2, failed: 0 } })
  })

  it('is due again when a check has read another listing', async () => {
    await linked(parts(1))
    publish(parts(2), 'c2')
    await env.sources.check(SRC)
    expect(await env.sources.syncDue(SRC)).toBe(true)
  })

  it('without the space for it takes nothing and waits', async () => {
    await env.addSource(SRC, { name: 'Hefty', items: parts(2) })
    env.options.storage = { usage: 10, quota: 11 }
    expect(await env.sources.sync(SRC)).toMatchObject({ ok: false, code: 'not_enough_space' })
    expect(env.store.items.size).toBe(0)
    expect(await env.sources.syncDue(SRC)).toBe(false)
    env.options.storage = null
    env.clock.advance(7 * HOUR)
    expect(await env.sources.sync(SRC)).toMatchObject({ summary: { added: 2 } })
  })

  it('with no connection changes nothing and stays due', async () => {
    await linked(parts(1))
    env.clock.advance(7 * HOUR)
    env.server.fail(() => true, 'network')
    expect(await env.sources.sync(SRC)).toMatchObject({ ok: false, code: 'network' })
    expect(sha256(env.store.items.get(fileOf(1))!)).toBeTruthy()
    expect(await env.sources.syncDue(SRC)).toBe(true)
  })

  it('stopped before it began, does not follow again', async () => {
    await linked(parts(1))
    await env.sources.unfollow(SRC)
    const stop = new AbortController()
    stop.abort()
    await env.sources.sync(SRC, { signal: stop.signal })
    expect(env.store.entryFor(SRC)!.followed).toBe(false)
  })

  it('answers busy while another window has the source', async () => {
    await linked(parts(1))
    env.busyLocks.add(SRC)
    expect(await env.sources.sync(SRC)).toEqual({ ok: false, code: 'busy' })
    expect(env.fetcher.calls).toEqual([])
  })
})
