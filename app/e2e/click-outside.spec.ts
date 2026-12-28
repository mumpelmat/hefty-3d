import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** A double-click opens what a click selects, one level at a time. A click
 *  outside what is open closes one level. */

type Vec3 = [number, number, number]

async function point(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

async function click(page: Page, w: Vec3, clickCount = 1, dy = 0): Promise<void> {
  const p = await point(page, w)
  await page.mouse.move(p.x, p.y + dy)
  await page.mouse.click(p.x, p.y + dy, { clickCount })
  // Past the double-click time, so two calls are two clicks.
  await page.waitForTimeout(600)
}

/** How many levels are open: the crumbs of the path strip marked "editing". */
const levels = (page: Page): Promise<number> =>
  page.locator('[data-testid="selection-path-crumb"][data-editing="true"]').count()

const EMPTY: Vec3 = [4, -4, 0]

/** A group holding a solid and a group of two solids, and a solid beside it. */
async function setup(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    const a = h.drawBox([0, 0, 0], [2, 2, 0], 1)
    const b = h.drawBox([3, 0, 0], [5, 2, 0], 1)
    const c = h.drawBox([6, 0, 0], [8, 2, 0], 1)
    h.drawBox([10, 0, 0], [12, 2, 0], 1)
    const inner = h.groupNodes([{ kind: 'object', id: b }, { kind: 'object', id: c }])
    h.groupNodes([{ kind: 'object', id: a }, { kind: 'group', id: inner }])
    h.setCamera({ position: [6, -14, 14], target: [6, 0, 0], up: [0, 0, 1], fovDeg: 45 })
  })
  await page.keyboard.press('Space')
}

test('double-clicks open level by level, and each click outside closes one', async ({ page }) => {
  await setup(page)
  const in1: Vec3 = [4, 1, 1]
  await click(page, in1, 2)
  expect(await levels(page)).toBe(1)
  await click(page, in1, 2)
  expect(await levels(page)).toBe(2)
  await click(page, in1, 2)
  expect(await levels(page), 'the solid itself').toBe(3)

  // On the open solid is inside, on its outline too.
  await click(page, in1)
  await click(page, [4, 0, 0], 1, 2)
  expect(await levels(page)).toBe(3)

  await click(page, EMPTY)
  expect(await levels(page)).toBe(2)
  // A part of the model that is not open is outside as well.
  await click(page, [1, 1, 1])
  expect(await levels(page)).toBe(1)
  await click(page, [11, 1, 1])
  expect(await levels(page)).toBe(0)
  await click(page, EMPTY)
  expect(await levels(page)).toBe(0)
})

test('a double-click on empty space closes one level, not two', async ({ page }) => {
  await setup(page)
  await click(page, [4, 1, 1], 2)
  await click(page, [4, 1, 1], 2)
  expect(await levels(page)).toBe(2)
  await click(page, EMPTY, 2)
  expect(await levels(page)).toBe(1)
})

test('a click on another part of what is open selects it and closes nothing', async ({ page }) => {
  await setup(page)
  await click(page, [4, 1, 1], 2)
  await click(page, [1, 1, 1])
  expect(await levels(page)).toBe(1)
  expect(await page.evaluate(() => window.__hew_test!.getSelection())).toMatchObject([{ kind: 'object' }])
})

test('a marquee begun outside, and a Shift-click there, close nothing', async ({ page }) => {
  await setup(page)
  await click(page, [4, 1, 1], 2)
  const from = await point(page, [-2, -3, 0])
  const to = await point(page, [2.5, 3, 1])
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(600)
  expect(await levels(page)).toBe(1)
  await page.keyboard.down('Shift')
  await click(page, EMPTY)
  await page.keyboard.up('Shift')
  expect(await levels(page)).toBe(1)
})

test('a double-click on the outline of a group opens it', async ({ page }) => {
  await setup(page)
  // The bottom front edge, two pixels below: the ray misses every face.
  await click(page, [4, 0, 0], 2, 2)
  expect(await levels(page)).toBe(1)
})
