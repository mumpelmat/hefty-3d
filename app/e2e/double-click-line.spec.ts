import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** A double-click on a line takes the line and the lines touching its ends; a
 *  third click takes the whole shape. A line of something closed opens it,
 *  one level per double-click, until the line itself is in reach. */

type Vec3 = [number, number, number]

async function click(page: Page, w: Vec3, clickCount: number): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  await page.mouse.move(box.x + p.x, box.y + p.y)
  await page.mouse.click(box.x + p.x, box.y + p.y, { clickCount })
  // Past the double-click time, so two calls are two gestures.
  await page.waitForTimeout(600)
}

const kinds = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.__hew_test!.getSelection().map((s) => s.kind).sort())

const levels = (page: Page): Promise<number> =>
  page.locator('[data-testid="selection-path-crumb"][data-editing="true"]').count()

async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [3, 2, 14], target: [3, 2.001, 0], up: [0, 1, 0], fovDeg: 45 })
  })
  await page.keyboard.press('Space')
}

test('free lines: one, then its neighbors, then the whole shape', async ({ page }) => {
  await boot(page)
  await page.evaluate(() => {
    // Five lines in a row, so the middle one has neighbors and lines beyond.
    window.__hew_test!.drawLineChain([[0, 0, 0], [2, 0, 0], [2, 2, 0], [4, 2, 0], [4, 4, 0], [6, 4, 0]])
  })
  const middle: Vec3 = [3, 2, 0]
  await click(page, middle, 1)
  expect(await kinds(page)).toEqual(['draft-edge'])
  await click(page, middle, 2)
  expect(await kinds(page)).toEqual(['draft-edge', 'draft-edge', 'draft-edge'])
  await click(page, middle, 3)
  expect(await kinds(page)).toEqual(['draft-island'])
})

test('a line on a solid in nested groups: each double-click opens a level, then it takes the lines', async ({ page }) => {
  await boot(page)
  const box = await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [6, 5, 0], 1))
  // Drawn while the solid is open, so the lines are the solid's own.
  await click(page, [5.5, 0.5, 1], 2)
  await page.keyboard.press('l')
  const chain: Vec3[] = [[1, 1, 1], [2, 1.3, 1], [2.4, 3, 1], [4, 3.4, 1], [4.3, 4.2, 1], [5.3, 4.4, 1]]
  for (const p of chain) await click(page, p, 1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await click(page, [8, -1, 0], 1)
  await page.evaluate((box) => {
    const h = window.__hew_test!
    const inner = h.groupNodes([{ kind: 'object', id: box }])
    const beside = h.drawBox([7, 3, 0], [8, 4, 0], 1)
    h.groupNodes([{ kind: 'group', id: inner }, { kind: 'object', id: beside }])
  }, box)

  const middle: Vec3 = [3.2, 3.2, 1]
  for (const level of [1, 2, 3]) {
    await click(page, middle, 2)
    expect(await levels(page)).toBe(level)
  }
  await click(page, middle, 2)
  expect(await levels(page)).toBe(3)
  expect(await kinds(page)).toEqual(['draft-edge', 'draft-edge', 'draft-edge'])
})
