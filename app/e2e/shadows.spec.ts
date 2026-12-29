import { test, expect, type Page } from './helpers/test'

/**
 * View ▸ Shadows and the Shadows section: the sun of a place, a day and an
 * hour. They belong to the file and to its Scenes, and are no undo step.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

type Rgb = { r: number; g: number; b: number }
const ready = (page: Page) => page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hew.displayBarShown', '1')
    localStorage.setItem('hew.settings.trayLayout', JSON.stringify({ modelInfo: false, objectInfo: false, materials: false, styles: false, shadows: true, tags: false, scenes: true }))
  })
  await page.goto('/')
  await ready(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.drawBox([0, 0, 0], [1, 1, 0], 1)
    h.setCamera({ position: [4, 3.5, 6], target: [1, 0.9, 0] })
  })
})

const at = (page: Page, p: [number, number, number]) =>
  page.evaluate((q) => { const c = window.__hew_test!.pixelColorAt(q) as Rgb; return c.r + c.g + c.b }, p)
const info = (page: Page) => page.evaluate(() => window.__hew_test!.getSunShadowInfo())
const bar = (page: Page) => page.locator('[data-display-command="toggle-shadows"]')
const shows = (page: Page) => page.getByRole('checkbox', { name: 'Show shadows' })

// On a June afternoon the shadow falls to the north-east of the box, in the
// morning to the west of it.
const NORTH_EAST: [number, number, number] = [1.2, 1.22, 0]
const WEST: [number, number, number] = [-0.35, 0.6, 0]
/** Ground no shadow reaches. */
const OPEN: [number, number, number] = [1.7, -0.45, 0]

test('the bar, the menu and the section switch them, and the ground shows them', async ({ page }) => {
  const plain = await at(page, NORTH_EAST)
  const steps = await page.evaluate(() => window.__hew_test!.canUndo())
  await expect(bar(page)).toHaveAttribute('aria-pressed', 'false')
  await bar(page).click()
  await expect(shows(page)).toBeChecked()
  await expect.poll(() => at(page, NORTH_EAST)).toBeLessThan(plain - 60)
  expect(Math.abs((await at(page, OPEN)) - plain)).toBeLessThan(40)
  expect(await page.evaluate(() => window.__hew_test!.canUndo())).toBe(steps)

  await page.getByRole('checkbox', { name: 'On the ground' }).uncheck()
  await expect.poll(() => at(page, NORTH_EAST)).toBeGreaterThan(plain - 20)
  await page.getByRole('checkbox', { name: 'On the ground' }).check()
  await expect.poll(() => at(page, NORTH_EAST)).toBeLessThan(plain - 60)

  await page.getByRole('button', { name: /^view$/i }).click()
  const item = page.getByTestId('menu-bar').getByText(/Shadows$/)
  expect(await item.evaluate((e) => e.closest('div')?.textContent ?? '')).toContain('✓')
  await item.click()
  await expect(shows(page)).not.toBeChecked()
  await expect.poll(() => at(page, NORTH_EAST)).toBeGreaterThan(plain - 20)
})

test('they follow the time, and the section says when the sun is down', async ({ page }) => {
  await page.evaluate(() => window.__hew_test!.setCamera({ position: [-2, 0.4, 7], target: [0, 0.5, 0] }))
  await bar(page).click()
  await expect.poll(async () => (await info(page)).drawn).toBe(true)
  const lit = await at(page, WEST)
  await page.getByLabel('Time', { exact: true }).fill(String(8 * 60))
  await expect.poll(() => at(page, WEST)).toBeLessThan(lit - 60)
  await expect(page.getByText(/^Sunrise 5:18.AM, sunset 9:40.PM$/)).toBeVisible()

  await page.getByLabel('Date', { exact: true }).fill('2026-12-21')
  await expect(page.getByText(/sunset 4:2\d.PM/)).toBeVisible()

  // Tromsø has no day at all then.
  await page.getByLabel('Place', { exact: true }).selectOption('NO/Tromsø')
  await expect(page.getByText(/The sun does not rise on this day/)).toBeVisible()
  await expect(page.getByText(/The sun is below the horizon now/)).toBeVisible()
  await expect.poll(async () => (await info(page)).drawn).toBe(false)
})

test('a view that turns draws no new shadow map', async ({ page }) => {
  await bar(page).click()
  await expect.poll(async () => (await info(page)).drawn).toBe(true)
  const { passes } = await info(page)
  for (const x of [4, 3.6, 3.2, 2.8]) {
    await page.evaluate((v) => window.__hew_test!.setCamera({ position: [v, 3.5, 6], target: [1, 0.9, 0] }), x)
    await at(page, OPEN)
  }
  expect((await info(page)).passes).toBe(passes)
})

test('the file keeps them, and a file without them has none', async ({ page }) => {
  const bare = await page.evaluate(() => window.__hew_test!.save())
  await bar(page).click()
  await page.getByRole('checkbox', { name: 'Soft edges' }).uncheck()
  const withSun = await page.evaluate(() => window.__hew_test!.save())
  await page.evaluate((b) => window.__hew_test!.load(b), bare)
  await expect(shows(page)).not.toBeChecked()
  await expect.poll(async () => (await info(page)).on).toBe(false)
  await page.evaluate((b) => window.__hew_test!.load(b), withSun)
  await expect(shows(page)).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Soft edges' })).not.toBeChecked()
  await expect.poll(async () => (await info(page)).drawn).toBe(true)
})

test('each Scene brings its own shadows', async ({ page }) => {
  const add = page.getByRole('button', { name: 'Add Scene' }).first()
  await bar(page).click()
  await expect(shows(page)).toBeChecked()
  await add.click()
  await page.keyboard.press('Enter')
  await shows(page).uncheck()
  await add.click()
  await page.keyboard.press('Enter')
  await page.getByText('Scene 1', { exact: true }).first().click()
  await expect(shows(page)).toBeChecked()
  await expect.poll(async () => (await info(page)).drawn).toBe(true)
  await page.getByText('Scene 2', { exact: true }).first().click()
  await expect(shows(page)).not.toBeChecked()
  await expect.poll(async () => (await info(page)).on).toBe(false)
})
