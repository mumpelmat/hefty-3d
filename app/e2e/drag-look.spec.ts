import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** While a thing is moved or turned it is drawn in full where it goes, and
 *  faint where it stood. A copy is the other way round until it lands. */

type Vec3 = [number, number, number]
const COPY_KEY = process.platform === 'darwin' ? 'Alt' : 'Control'

async function point(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

/** How red the pixel drawn at `w` is, over its other colors. */
async function red(page: Page, w: Vec3): Promise<number> {
  const c = (await page.evaluate((w) => window.__hew_test!.pixelColorAt(w), w))!
  return c.r - Math.max(c.g, c.b)
}

const FULL = 120

async function setup(page: Page): Promise<string> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  return page.evaluate(() => {
    const h = window.__hew_test!
    const id = h.drawBox([0, 0, 0], [2, 2, 0], 1)
    h.paintObject(id, h.addMaterial('Red', 220, 40, 30, 255))
    h.setCamera({ position: [4, -12, 13], target: [3, 1, 0], up: [0, 0, 1], fovDeg: 45 })
    h.selectNodes([{ kind: 'object', id }])
    return id
  })
}

test('Move: the thing goes in full and stays behind faint; the copy key turns that round; Escape ends it', async ({ page }) => {
  await setup(page)
  const here: Vec3 = [1, 1.5, 1]
  const there: Vec3 = [5, 1.5, 1]
  await page.keyboard.press('m')
  const from = await point(page, [0, 0, 0])
  const to = await point(page, [4, 0, 0])
  await page.mouse.click(from.x, from.y)
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await expect.poll(() => red(page, there)).toBeGreaterThan(FULL)
  const faint = await red(page, here)
  expect(faint).toBeLessThan(FULL)

  await page.keyboard.press(COPY_KEY)
  await page.mouse.move(to.x + 1, to.y)
  await expect.poll(() => red(page, here)).toBeGreaterThan(FULL)
  expect(await red(page, there)).toBeLessThan(FULL)

  await page.keyboard.press('Escape')
  await expect.poll(() => red(page, there)).toBeLessThan(10)
  expect(await red(page, here)).toBeGreaterThan(FULL)
})

test('a move that lands leaves the thing in full in its new place', async ({ page }) => {
  await setup(page)
  await page.keyboard.press('m')
  const from = await point(page, [0, 0, 0])
  const to = await point(page, [4, 0, 0])
  await page.mouse.click(from.x, from.y)
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.keyboard.type('4')
  await page.keyboard.press('Enter')
  await expect.poll(() => red(page, [5, 1.5, 1])).toBeGreaterThan(FULL)
  expect(await red(page, [1, 1.5, 1])).toBeLessThan(10)
})

test('Rotate looks the same way', async ({ page }) => {
  await setup(page)
  await page.keyboard.press('q')
  for (const w of [[2, 0, 0], [0, 0, 0]] as Vec3[]) {
    const p = await point(page, w)
    await page.mouse.move(p.x - 2, p.y - 2)
    await page.mouse.click(p.x, p.y)
  }
  const to = await point(page, [2, 3, 0])
  await page.mouse.move(to.x, to.y, { steps: 6 })
  // Turned a quarter about (2, 0): what stood over x 0 to 2 lies over x 2 to 4.
  await expect.poll(async () => [await red(page, [3.2, 1, 1]), await red(page, [0.8, 1, 1])].map((r) => r > FULL)).toEqual([true, false])
})
