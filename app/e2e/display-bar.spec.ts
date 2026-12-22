/**
 * View ▸ Display Bar: the strip under the menu bar is off until the View
 * menu turns it on, stays on across a reload, and its buttons are the menu's
 * own switches: the bar and the View menu agree on X-ray and Wireframe, and
 * Parallel Projection and a standard view reach the camera.
 */
import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
}

async function viewMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^view$/i }).click()
  await expect(page.getByText('Display Bar')).toBeVisible()
}

async function viewMenuCheck(page: Page, name: string): Promise<boolean> {
  await viewMenu(page)
  const on = (await page.getByText(name).first().evaluate((e) => e.closest('div')?.textContent ?? '')).includes('✓')
  await page.keyboard.press('Escape')
  if (await page.getByText('Display Bar').isVisible()) await page.getByRole('button', { name: /^view$/i }).click()
  return on
}

const bar = (page: Page) => page.getByTestId('display-bar')
const btn = (page: Page, command: string) => page.locator(`[data-display-command="${command}"]`)

test('View ▸ Display Bar shows the bar, and its buttons are the menu\'s switches', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await expect(bar(page)).toHaveCount(0)

  await viewMenu(page)
  await page.getByText('Display Bar').click()
  await expect(bar(page)).toBeVisible()

  // X-ray from the bar: the View menu agrees, Shaded is no longer pressed.
  await btn(page, 'toggle-xray').click()
  await expect(btn(page, 'toggle-xray')).toHaveAttribute('aria-pressed', 'true')
  await expect(btn(page, 'display-shaded')).toHaveAttribute('aria-pressed', 'false')
  expect(await viewMenuCheck(page, 'X-ray')).toBe(true)

  // Wireframe replaces it; Shaded turns it off again.
  await btn(page, 'toggle-wireframe').click()
  await expect(btn(page, 'toggle-xray')).toHaveAttribute('aria-pressed', 'false')
  expect(await viewMenuCheck(page, 'Wireframe')).toBe(true)
  await btn(page, 'display-shaded').click()
  await expect(btn(page, 'display-shaded')).toHaveAttribute('aria-pressed', 'true')
  expect(await viewMenuCheck(page, 'Wireframe')).toBe(false)

  // The grid from the View menu: the bar follows.
  await expect(btn(page, 'toggle-grid')).toHaveAttribute('aria-pressed', 'true')
  await viewMenu(page)
  await page.getByText('Grid').first().click()
  await expect(btn(page, 'toggle-grid')).toHaveAttribute('aria-pressed', 'false')

  // The camera: one button for both projections, named after the one that is on.
  await expect(btn(page, 'toggle-parallel-projection')).toHaveAttribute('aria-label', 'Perspective')
  await btn(page, 'toggle-parallel-projection').click()
  await expect.poll(() => page.evaluate(() => window.__hew_test!.getCameraState().projection)).toBe('parallel')
  await expect(btn(page, 'toggle-parallel-projection')).toHaveAttribute('aria-label', 'Parallel Projection')

  // No section plane is placed, so there is no frame to hide.
  await expect(btn(page, 'toggle-section-planes')).toBeDisabled()

  // The choice is kept across a reload.
  await page.reload()
  await ready(page)
  await expect(bar(page)).toBeVisible()
})

test('the mark left of File opens About Hefty', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  const mark = page.getByTestId('menu-app-icon')
  const file = page.getByTestId('menu-bar').getByText('File', { exact: true })
  expect((await mark.boundingBox())!.x).toBeLessThan((await file.boundingBox())!.x)
  await mark.click()
  await expect(page.getByRole('dialog', { name: /About Hefty/ })).toBeVisible()
})
