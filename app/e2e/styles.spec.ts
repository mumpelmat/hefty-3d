import { test, expect, type Page } from '@playwright/test'

/**
 * Tray ▸ Styles: a style that comes with the app is one click away, travels
 * in the file and with a Scene, and changes nothing of the model itself.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

type Rgb = { r: number; g: number; b: number }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hew.settings.trayLayout', JSON.stringify({ modelInfo: false, objectInfo: false, materials: false, styles: true, tags: false, scenes: true }))
  })
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    const id = h.drawBox([0, 0, 0], [1, 1, 0], 1)
    h.paintObject(id, h.addMaterial('Red', 200, 20, 20, 255))
    h.setCamera({ position: [0.5, -6, 5], target: [0.5, 0.5, 0.4] })
  })
})

const top = (page: Page) => page.evaluate(() => window.__hew_test!.pixelColorAt([0.4, 0.4, 1]) as Rgb)
/** The ground well beside the box: what the background shows. */
const beside = (page: Page) => page.evaluate(() => window.__hew_test!.pixelColorAt([-1.33, 0.37, 0]) as Rgb)
const panel = (page: Page) => page.locator('[data-styles-panel]')
const tile = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })

test('a click draws in a style, and the default brings the model back as it was', async ({ page }) => {
  const plain = await top(page)
  expect(plain.r - plain.g).toBeGreaterThan(80)
  await tile(page, 'CAD dark').click()
  await expect.poll(async () => (await top(page)).r).toBeLessThan(70)
  await expect.poll(async () => (await beside(page)).r).toBeLessThan(70)
  await panel(page).getByRole('tab', { name: 'In this model' }).click()
  await tile(page, 'Hefty default').click()
  await expect.poll(async () => (await top(page)).r).toBeGreaterThan(plain.r - 6)
})

test('a changed style is in the file, and Reset takes the change back', async ({ page }) => {
  await tile(page, 'White model').click()
  await panel(page).getByLabel('Front color').fill('#20c040')
  await expect.poll(async () => { const c = await top(page); return c.g - c.r }).toBeGreaterThan(60)
  // The change is stored once it rests.
  await expect.poll(() => page.evaluate(() => new TextDecoder('latin1').decode(new Uint8Array(window.__hew_test!.save())).length)).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.load(h.save())
  })
  await expect.poll(async () => { const c = await top(page); return c.g - c.r }).toBeGreaterThan(60)
  await panel(page).getByRole('button', { name: 'Reset' }).click()
  await expect.poll(async () => { const c = await top(page); return Math.abs(c.g - c.r) }).toBeLessThan(12)
})

test('a style switches the axes and gives them colors, and View ▸ Axes follows', async ({ page }) => {
  // Along the red axis, past the box.
  const axis = () => page.evaluate(() => window.__hew_test!.pixelColorAt([2.4, 0, 0]) as Rgb)
  await tile(page, 'Hidden line').click()
  await panel(page).getByRole('tab', { name: 'Axes and grid' }).click()
  await panel(page).getByLabel('Red axis').fill('#1030ff')
  await expect.poll(async () => { const c = await axis(); return c.b - c.r }).toBeGreaterThan(120)
  await panel(page).getByRole('combobox', { name: 'Axes' }).selectOption('off')
  await expect.poll(async () => { const c = await axis(); return Math.abs(c.b - c.r) }).toBeLessThan(40)
  const view = page.getByTestId('menu-bar')
  await view.getByRole('button', { name: 'View' }).click()
  await view.getByText('Axes', { exact: true }).click()
  await expect(panel(page).getByRole('combobox', { name: 'Axes' })).toHaveValue('on')
  await expect.poll(async () => { const c = await axis(); return c.b - c.r }).toBeGreaterThan(120)
})

test('Purge Unused takes the styles out that nothing uses', async ({ page }) => {
  for (const name of ['Marker', 'Pencil', 'Ink']) await tile(page, name).click()
  await page.getByRole('button', { name: 'Purge unused styles…' }).click()
  const ask = page.getByRole('dialog')
  await expect(ask).toContainText('2 styles: Marker, Pencil')
  await ask.getByRole('button', { name: 'Purge', exact: true }).click()
  await panel(page).getByRole('tab', { name: 'In this model' }).click()
  await expect(panel(page).locator('[data-style-tile]')).toHaveText(['Hefty default', 'Ink'])
})

test('each Scene brings its own style', async ({ page }) => {
  const add = page.getByRole('button', { name: 'Add Scene' }).first()
  await add.click()
  await page.keyboard.press('Enter')
  await tile(page, 'Blueprint').click()
  await add.click()
  await page.keyboard.press('Enter')
  await page.getByText('Scene 1', { exact: true }).first().click()
  await expect.poll(async () => { const c = await top(page); return c.r - c.b }).toBeGreaterThan(80)
  await page.getByText('Scene 2', { exact: true }).first().click()
  await expect.poll(async () => { const c = await top(page); return c.b - c.r }).toBeGreaterThan(60)
})

test('Save to Library keeps a style for other models', async ({ page }) => {
  await tile(page, 'Marker').click()
  const name = panel(page).getByRole('textbox', { name: 'Name of the style' })
  await name.fill('House style')
  await name.press('Enter')
  await panel(page).getByRole('button', { name: 'Save to Library' }).click()
  await expect(panel(page).getByRole('region', { name: 'My styles' }).getByRole('button', { name: 'House style' })).toBeVisible()
  await page.getByRole('button', { name: 'Library', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Library' })
  await dialog.getByRole('tab', { name: /^Styles/ }).click()
  await expect(dialog.getByText('House style').first()).toBeVisible()
  await expect(dialog.getByText('Chalk on a blackboard').first()).toBeVisible()
})

test('a section fills the cut faces in the color of the style', async ({ page }) => {
  await page.evaluate(() => window.__hew_test!.setSectionPlane({ origin: [0, 0, 0.5], normal: [0, 0, 1], active: true }))
  await tile(page, 'Section drawing').click()
  await expect.poll(async () => {
    const c = await page.evaluate(() => window.__hew_test!.pixelColorAt([0.4, 0.45, 0.5]) as Rgb)
    return c.r - c.g
  }).toBeGreaterThan(90)
})

test('a picture is seen from where it was taken, and again after looking around', async ({ page }) => {
  const camera = () => page.evaluate(() => window.__hew_test!.getCamera())
  const first = await camera()
  await tile(page, 'Timber construction').click()
  await expect.poll(async () => (await camera()).position).not.toEqual(first.position)
  await page.waitForTimeout(700)
  const there = await camera()
  // The box stands on the bench, brown beside it and not the plain ground.
  const bench = await page.evaluate(() => window.__hew_test!.pixelColorAt([-0.3, 0.3, 0]) as Rgb)
  expect(bench.r - bench.b).toBeGreaterThan(50)
  await page.evaluate(() => window.__hew_test!.setCamera({ position: [6, 6, 6], target: [0, 0, 0] }))
  await panel(page).getByRole('tab', { name: 'Background' }).click()
  await panel(page).getByRole('button', { name: 'Back to the picture' }).click()
  await expect.poll(async () => (await camera()).position[0]).toBeCloseTo(there.position[0], 3)
  // Leaving the picture leaves its view.
  await page.waitForTimeout(700)
  await tile(page, 'Marker').click()
  await expect.poll(async () => (await camera()).position[0]).not.toBeCloseTo(there.position[0], 3)
})

test('a style switches the ground grid, and View ▸ Grid follows', async ({ page }) => {
  await tile(page, 'Chalk on a blackboard').click()
  await panel(page).getByRole('tab', { name: 'Axes and grid' }).click()
  const grid = panel(page).getByRole('combobox', { name: 'Ground grid' })
  await expect(grid).toHaveValue('off')
  const view = page.getByTestId('menu-bar')
  await view.getByRole('button', { name: 'View' }).click()
  await view.getByText('Grid', { exact: true }).click()
  await expect(grid).toHaveValue('on')
})

test('an icon says what it is as soon as the pointer rests on it', async ({ page }) => {
  await tile(page, 'Marker').click()
  const tip = page.getByRole('tooltip')
  await panel(page).getByRole('tab', { name: 'Watermarks' }).hover()
  await expect(tip).toHaveText('Watermarks', { timeout: 1000 })
  await panel(page).getByRole('tab', { name: 'Lines' }).hover()
  await expect(tip).toHaveText('Lines', { timeout: 500 })
  await page.mouse.move(400, 400)
  await expect(tip).toHaveCount(0)
  await page.getByRole('button', { name: 'Add Scene' }).first().hover()
  await expect(tip).toHaveText('Add Scene', { timeout: 1000 })
})
