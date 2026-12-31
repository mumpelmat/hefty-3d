import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Escape clears the selection before it leaves what is open: one layer per
 *  press. An object that is selected only because it was opened is no layer. */

type Vec3 = [number, number, number]

async function click(page: Page, w: Vec3, clickCount = 1): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  await page.mouse.move(box.x + p.x, box.y + p.y)
  await page.mouse.click(box.x + p.x, box.y + p.y, { clickCount })
  // Past the double-click time, so two calls are two clicks.
  await page.waitForTimeout(600)
}

const levels = (page: Page): Promise<number> =>
  page.locator('[data-testid="selection-path-crumb"][data-editing="true"]').count()

const selected = (page: Page): Promise<number> => page.evaluate(() => window.__hew_test!.getSelection().length)

async function setup(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    const a = h.drawBox([0, 0, 0], [2, 2, 0], 1)
    const b = h.drawBox([3, 0, 0], [5, 2, 0], 1)
    h.drawBox([10, 0, 0], [12, 2, 0], 1)
    h.groupNodes([{ kind: 'object', id: a }, { kind: 'object', id: b }])
    h.setCamera({ position: [6, -14, 14], target: [6, 0, 0], up: [0, 0, 1], fovDeg: 45 })
  })
  await page.keyboard.press('Space')
}

test('Escape clears the selection at the top level, in any idle tool', async ({ page }) => {
  await setup(page)
  await click(page, [11, 1, 1])
  expect(await selected(page)).toBe(1)
  await page.keyboard.press('Escape')
  expect(await selected(page)).toBe(0)

  await click(page, [11, 1, 1])
  await page.keyboard.press('m')
  expect(await selected(page)).toBe(1)
  await page.keyboard.press('Escape')
  expect(await selected(page)).toBe(0)
})

test('inside a group, Escape clears the selection first and leaves the group next', async ({ page }) => {
  await setup(page)
  await click(page, [1, 1, 1], 2)
  expect(await levels(page)).toBe(1)
  await click(page, [4, 1, 1])
  expect(await selected(page)).toBe(1)
  await page.keyboard.press('Escape')
  expect(await selected(page)).toBe(0)
  expect(await levels(page), 'the group stays open').toBe(1)
  await page.keyboard.press('Escape')
  await expect.poll(() => levels(page)).toBe(0)
})

test('an object just opened takes one Escape to leave', async ({ page }) => {
  await setup(page)
  await click(page, [1, 1, 1], 2)
  await click(page, [1, 1, 1], 2)
  expect(await levels(page), 'the group, and the object in it').toBe(2)
  expect(await selected(page), 'opening it leaves it selected').toBe(1)
  await page.keyboard.press('Escape')
  await expect.poll(() => levels(page)).toBe(1)
})
