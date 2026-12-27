import { test, expect, type Page } from '@playwright/test'

/**
 * Copy in one window, paste in another: two browser tabs with a document
 * each, over the system's clipboard. The desktop app reads and writes the
 * same HTML (`src/clipboard/sharedClipboard.ts`).
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

const boot = async (page: Page): Promise<void> => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
}
const count = (page: Page) => page.evaluate(() => window.__hew_test!.getObjectCount())

test('objects copied in one tab paste in another, at the cursor and in place', async ({ page, context }) => {
  await boot(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.selectObjects([h.drawBox([3, 1, 0], [4, 2, 0], 1)])
  })
  await page.locator('canvas').first().hover()
  await page.keyboard.press('ControlOrMeta+c')
  await expect(page.getByText('Copied 1 object')).toBeVisible()

  const other = await context.newPage()
  await boot(other)
  await other.bringToFront()
  await other.locator('canvas').first().hover()
  await other.keyboard.press('ControlOrMeta+v')
  // The placement tool holds it at the cursor until a click.
  await other.waitForTimeout(600)
  await other.locator('canvas').first().click()
  await expect.poll(() => count(other)).toBe(1)

  // In place: where it stood in the first tab.
  await other.keyboard.press('ControlOrMeta+Shift+v')
  await expect.poll(() => count(other)).toBe(2)
  const boxes = await other.evaluate(() => {
    const h = window.__hew_test!
    return h.getObjectIds().map((id) => h.getObjectBounds(id).map((n) => Math.round(n * 1e6) / 1e6))
  })
  expect(boxes).toContainEqual([3, 1, 0, 4, 2, 1])
})

test('a paste with nothing of Hefty\'s on the clipboard says so', async ({ page }) => {
  await boot(page)
  // Whatever an earlier test copied goes: text from another program.
  await page.evaluate(() => {
    const field = document.body.appendChild(document.createElement('textarea'))
    field.value = 'plain text'
    field.select()
    document.execCommand('copy')
    field.remove()
  })
  await page.locator('canvas').first().hover()
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByText('There is nothing from Hefty on the clipboard.')).toBeVisible()
})
