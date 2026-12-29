import { test, expect, type Page } from './helpers/test'
import { FakeWeb, fixtureItem, fixtureNewer, indexEntry, sourceOf } from './helpers/sourcesFixture'

/**
 * The standard library: a source every Library has from the start. It is
 * loaded in the background without a click and kept current, and it says
 * nothing when it cannot be read. GitHub is the fake network throughout.
 */

const COMMIT = 'b'.repeat(40)
const LATER = 'c'.repeat(40)
const RESOLVE = 'https://api.github.com/repos/mumpelmat/hefty-catalog/commits/library'
const folder = (commit: string): string => `https://raw.githubusercontent.com/mumpelmat/hefty-catalog/${commit}/`

/** Three components, and one style beside them. */
function publish(host: FakeWeb, commit: string, change?: (index: ReturnType<typeof sourceOf>['index'], files: ReturnType<typeof sourceOf>['files']) => void): void {
  const { index, files, thumbs } = sourceOf('Hefty', folder(commit), 3)
  const style = fixtureItem(17)
  const path = `Styles/${style.key}.hew`
  const listed = { ...index, styles: [indexEntry(style, { path, category: 'Styles' })] }
  files.push({ path, bytes: style.bytes })
  change?.(listed, files)
  host.publishSource(folder(commit), listed, files, thumbs)
  host.serve(RESOLVE, { body: commit, type: 'text/plain' })
}

async function boot(page: Page, host: FakeWeb): Promise<void> {
  await host.install(page)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded') === null) {
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('hew.settings.standardLibrary', 'true')
    }
  })
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
}

const file = (page: Page): Promise<{ sync?: { have: string[]; at: string; unfinished: boolean }; followed?: boolean; skipped?: string[] } | null> =>
  page.evaluate(async () => {
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('library')
      const text = await (await (await dir.getFileHandle('.sources.json')).getFile()).text()
      return JSON.parse(text).sources[0] ?? null
    } catch {
      return null
    }
  })

async function openLibrary(page: Page) {
  await page.keyboard.press('Shift+L')
  const dialog = page.getByRole('dialog', { name: 'Library' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('fills the Library by itself, styles included, and marks where the items come from', async ({ page }) => {
  const host = new FakeWeb()
  publish(host, COMMIT)
  await boot(page, host)
  await expect.poll(async () => (await file(page))?.sync?.have.length, { timeout: 20_000 }).toBe(4)
  const dialog = await openLibrary(page)
  const part = dialog.getByRole('option', { name: /Part 01/ })
  await expect(part).toBeVisible()
  await expect(part.getByText('Hefty', { exact: true })).toBeVisible()
  await expect(dialog.getByTestId('source-update-bar')).toHaveCount(0)
  await dialog.getByRole('tab', { name: /^Styles/ }).click()
  await expect(dialog.getByRole('option', { name: /Part 17/ })).toBeVisible()
})

test('brings what is new and changed, and not what was deleted', async ({ page }) => {
  const host = new FakeWeb()
  publish(host, COMMIT)
  await boot(page, host)
  await expect.poll(async () => (await file(page))?.sync?.have.length, { timeout: 20_000 }).toBe(4)
  // Deleted in the folder, not through the app.
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('library')).getDirectoryHandle('Components')
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) if (name.startsWith('part-02')) await dir.removeEntry(name)
  })
  publish(host, LATER, (index, files) => {
    const v2 = fixtureNewer(1)
    index.items[0] = indexEntry(v2)
    files[0] = { path: `Components/${v2.key}.hew`, bytes: v2.bytes }
    const four = fixtureItem(4)
    index.items.push(indexEntry(four))
    files.push({ path: `Components/${four.key}.hew`, bytes: four.bytes })
  })
  // The last pass was long ago.
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('library')
    const handle = await dir.getFileHandle('.sources.json')
    const json = JSON.parse(await (await handle.getFile()).text())
    json.sources[0].sync.at = '2020-01-01T00:00:00.000Z'
    const out = await handle.createWritable()
    await out.write(JSON.stringify(json))
    await out.close()
  })
  await page.reload()
  const one = fixtureItem(1)
  const two = fixtureItem(2)
  await expect.poll(async () => (await file(page))?.skipped, { timeout: 20_000 }).toEqual([two.id])
  await expect.poll(() => host.served.filter((u) => u.startsWith(folder(LATER))).sort()).toEqual(
    ['Components/part-01.hew', 'Components/part-04.hew', 'hew.json'].map((p) => folder(LATER) + p),
  )
  await expect.poll(async () => (await file(page))?.sync?.have.length).toBe(4)
  expect((await file(page))!.sync!.have).toContain(one.id)
})

test('says nothing when it cannot be read', async ({ page }) => {
  const host = new FakeWeb()
  host.serve(RESOLVE, 'abort')
  await boot(page, host)
  await expect.poll(() => host.outside.length, { timeout: 20_000 }).toBeGreaterThan(0)
  const dialog = await openLibrary(page)
  await expect(dialog.getByTestId('library-source-row')).toHaveCount(0)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test('switched off, it stops and what is loaded stays', async ({ page }) => {
  const host = new FakeWeb()
  publish(host, COMMIT)
  await boot(page, host)
  await expect.poll(async () => (await file(page))?.sync?.have.length, { timeout: 20_000 }).toBe(4)
  await page.evaluate(() => {
    localStorage.setItem('hew.settings.standardLibrary', 'false')
    window.dispatchEvent(new Event('hew:standard-library'))
  })
  await expect.poll(async () => (await file(page))?.followed).toBe(false)
  const dialog = await openLibrary(page)
  await expect(dialog.getByRole('option', { name: /Part 01/ })).toBeVisible()
})
