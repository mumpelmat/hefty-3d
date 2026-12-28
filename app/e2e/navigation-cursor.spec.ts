import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** The middle button turns the view under every tool, and Shift makes it
 *  move the view: the pointer says which, and the tool's own comes back. */

const cursor = (page: Page): Promise<string> =>
  page.locator('canvas').first().evaluate((el) => getComputedStyle(el).cursor)

async function toolCursor(page: Page, key: string): Promise<string> {
  await page.keyboard.press(key)
  await page.waitForTimeout(100)
  return cursor(page)
}

test('a middle-button drag shows the Orbit cursor, Pan with Shift, and then the tool’s own', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const box = (await page.locator('canvas').first().boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  const orbit = await toolCursor(page, 'o')
  const pan = await toolCursor(page, 'h')
  const line = await toolCursor(page, 'l')
  expect(new Set([orbit, pan, line]).size).toBe(3)

  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + 40, y + 10, { steps: 4 })
  await expect.poll(() => cursor(page)).toBe(orbit)
  await page.keyboard.down('Shift')
  await page.mouse.move(x + 60, y + 10, { steps: 2 })
  await expect.poll(() => cursor(page)).toBe(pan)
  await page.keyboard.up('Shift')
  await page.mouse.move(x + 80, y + 10, { steps: 2 })
  await expect.poll(() => cursor(page)).toBe(orbit)
  await page.mouse.up({ button: 'middle' })
  await expect.poll(() => cursor(page)).toBe(line)

  // Shift held at the press moves the view from the start.
  await page.keyboard.down('Shift')
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + 40, y + 30, { steps: 4 })
  await expect.poll(() => cursor(page)).toBe(pan)
  await page.mouse.up({ button: 'middle' })
  await page.keyboard.up('Shift')
  await expect.poll(() => cursor(page)).toBe(line)
})
