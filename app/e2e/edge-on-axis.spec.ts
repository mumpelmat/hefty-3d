import { test, expect, type Page } from '@playwright/test'
import { inferenceChip } from './helpers/inferenceChip'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Opening a box puts the drawing axes on one of its corners, so three of its
 *  edges lie on an axis. They are picked up like any other edge: the axis is
 *  the same line on screen and must not take the click. */

type Vec3 = [number, number, number]
/** On the upright edge that lies on the blue axis, off its middle. */
const ON_BLUE: Vec3 = [0, 0, 0.75]
const TOP: Vec3 = [1, 1.2, 1]

async function boot(page: Page): Promise<string> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const id = await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [-4, -5, 4], target: [0.8, 0.8, 0.5], up: [0, 0, 1], fovDeg: 40 })
    return h.drawBox([0, 0, 0], [2, 2, 0], 1)
  })
  await page.keyboard.press('Space')
  return id
}

async function hover(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  const at = { x: box.x + p.x, y: box.y + p.y }
  await page.mouse.move(at.x - 3, at.y - 3)
  await page.mouse.move(at.x, at.y)
  return at
}

async function click(page: Page, w: Vec3, clickCount = 1): Promise<void> {
  const p = await hover(page, w)
  await page.mouse.click(p.x, p.y, { clickCount })
  await page.waitForTimeout(600)
}

test('Select takes the edge on an axis, and says so first', async ({ page }) => {
  await boot(page)
  await click(page, TOP, 2)
  await hover(page, ON_BLUE)
  await expect.poll(() => inferenceChip(page)).toBe('Line')
  await click(page, ON_BLUE)
  expect(await page.evaluate(() => window.__hew_test!.getSelectedParts().map((p) => p.kind))).toEqual(['solid-edge'])
})

test('Move drags the edge on an axis, and the rest of the box stays', async ({ page }) => {
  const id = await boot(page)
  await click(page, TOP, 2)
  await page.keyboard.press('m')
  await hover(page, ON_BLUE)
  await expect.poll(() => inferenceChip(page)).toBe('Line')
  await click(page, ON_BLUE)
  // Opening the box put the drawing axes along it: red runs along world y.
  await page.keyboard.press('ArrowRight')
  await hover(page, [0, -0.4, 0.75])
  await page.keyboard.type('0.5')
  await page.keyboard.press('Enter')
  const bounds = (): Promise<number[]> =>
    page.evaluate((i) => [...window.__hew_test!.getObjectBounds(i)].map((v) => Math.round(v * 1e6) / 1e6), id)
  await expect.poll(bounds).toEqual([0, -0.5, 0, 2, 2, 1])
})
