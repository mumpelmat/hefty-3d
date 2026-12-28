import { test, expect, type Page } from '@playwright/test'

/**
 * View ▸ Isolate While Editing: with it on, whatever is open for editing is
 * all that is drawn, picked and snapped to. It follows the context into a
 * nested group and back out, ends with it, and is no document change.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

type Vec3 = [number, number, number]

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
})

/** Boxes of 1 m: a, b, c, d side by side. a+b form an inner group, that and c
 *  an outer one; d stands alone. */
async function build(page: Page): Promise<{ boxes: string[]; inner: string; outer: string }> {
  return page.evaluate(() => {
    const h = window.__hew_test!
    const boxes = [0, 2, 4, 6].map((x) => h.drawBox([x, 0, 0], [x + 1, 1, 0], 1))
    const inner = h.groupNodes([{ kind: 'object', id: boxes[0] }, { kind: 'object', id: boxes[1] }])
    const outer = h.groupNodes([{ kind: 'group', id: inner }, { kind: 'object', id: boxes[2] }])
    h.setCamera({ position: [3.5, -9, 8], target: [3.5, 0.5, 0.5] })
    return { boxes, inner, outer }
  })
}

async function at(page: Page, p: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const s = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), p)
  return { x: box.x + s.x, y: box.y + s.y }
}

async function enter(page: Page, p: Vec3): Promise<void> {
  const s = await at(page, p)
  await page.mouse.move(s.x, s.y)
  await page.mouse.click(s.x, s.y, { clickCount: 2 })
  await page.waitForTimeout(200)
}

/** The boxes drawn at full strength, by index. */
const shown = (page: Page, boxes: string[]) =>
  page.evaluate((ids) => {
    const iso = window.__hew_test!.getIsolation()
    const hidden = new Set(iso === null ? [] : iso.hiddenObjects)
    return ids.flatMap((id, i) => (hidden.has(id) ? [] : [i]))
  }, boxes)

const viewMenu = async (page: Page, item: string): Promise<void> => {
  const bar = page.getByTestId('menu-bar')
  await bar.getByRole('button', { name: 'View' }).click()
  await bar.getByText(item, { exact: true }).click()
}

const TOP = (i: number): Vec3 => [i * 2 + 0.5, 0.5, 1]
const chip = (page: Page) => page.locator('[data-dock-verb="toggle-isolate-edit"]')

test('the rest hides with the open group, follows a nested one, and returns on the way out', async ({ page }) => {
  const { boxes } = await build(page)
  await viewMenu(page, 'Isolate While Editing')
  // Nothing is open yet: nothing hides, and the dock does not offer it.
  expect(await shown(page, boxes)).toEqual([0, 1, 2, 3])
  await expect(chip(page)).toHaveCount(0)

  await enter(page, TOP(0))
  expect(await shown(page, boxes)).toEqual([0, 1, 2])
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'true')
  await enter(page, TOP(0))
  expect(await shown(page, boxes)).toEqual([0, 1])

  // What is hidden is not under the pointer either: the click is one on
  // empty space, which steps out of the inner group.
  const s = await at(page, TOP(3))
  await page.mouse.click(s.x, s.y)
  expect(await page.evaluate(() => window.__hew_test!.getSelection().length)).toBe(0)
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2])
  await enter(page, TOP(0))
  expect(await shown(page, boxes)).toEqual([0, 1])

  // An object of the inner group, then one Escape per level.
  await enter(page, TOP(1))
  expect(await shown(page, boxes)).toEqual([1])
  await page.keyboard.press('Escape')
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1])
  await page.keyboard.press('Escape')
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2])
  await page.keyboard.press('Escape')
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2, 3])
  expect(await page.evaluate(() => window.__hew_test!.getIsolation())).toBeNull()
})

test('a solid made while isolated stays, and undoing it keeps the rest hidden', async ({ page }) => {
  const { boxes } = await build(page)
  await viewMenu(page, 'Isolate While Editing')
  await enter(page, TOP(0))
  const made = await page.evaluate(() => window.__hew_test!.drawBox([0, 3, 0], [1, 4, 0], 1))
  await expect.poll(() => shown(page, [...boxes, made])).toEqual([0, 1, 2, 4])
  await page.evaluate(() => window.__hew_test!.undo())
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2])
})

test('the dock turns it on and off inside a part, and Show everything turns it off', async ({ page }) => {
  const { boxes } = await build(page)
  await enter(page, TOP(3))
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'false')
  expect(await shown(page, boxes)).toEqual([0, 1, 2, 3])
  await chip(page).click()
  await expect.poll(() => shown(page, boxes)).toEqual([3])
  await chip(page).click()
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2, 3])
  await chip(page).click()
  await page.getByRole('button', { name: 'Show everything' }).click()
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2, 3])
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'false')
})

test('another isolation goes first and hands back to it; the setting outlives a reload', async ({ page }) => {
  const { boxes } = await build(page)
  await viewMenu(page, 'Isolate While Editing')
  await enter(page, TOP(0))
  await page.evaluate((id) => window.__hew_test!.isolate([{ kind: 'object', id }]), boxes[1])
  expect(await shown(page, boxes)).toEqual([1])
  await page.getByRole('button', { name: 'Show everything' }).click()
  await expect.poll(() => shown(page, boxes)).toEqual([0, 1, 2])

  await page.reload()
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
  const again = await build(page)
  await enter(page, TOP(3))
  expect(await shown(page, again.boxes)).toEqual([3])
})

test('an open component hides the rest', async ({ page }) => {
  const { boxes } = await build(page)
  await viewMenu(page, 'Isolate While Editing')
  await page.evaluate((id) => window.__hew_test!.makeComponent([id]), boxes[3])
  await enter(page, TOP(3))
  const iso = await page.evaluate(() => window.__hew_test!.getIsolation())
  expect(iso).not.toBeNull()
  expect(iso!.hiddenObjects.length).toBeGreaterThanOrEqual(3)
  const colors = await page.evaluate(() => [0, 2, 4, 6].map((x) => window.__hew_test!.pixelColorAt([x + 0.5, 0.5, 1])))
  const key = (c: { r: number; g: number; b: number } | null): string => JSON.stringify(c)
  expect(key(colors[3])).not.toBe(key(colors[2]))
})
