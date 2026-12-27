import { test, expect, type Page } from '@playwright/test'

/**
 * View ▸ Clay Model: every face in one matt light tone. Glass stays glass
 * unless asked otherwise, a Scene restores the view, and the material
 * colours come back untouched.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

type Rgb = { r: number; g: number; b: number }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hew.settings.trayLayout', JSON.stringify({ modelInfo: false, objectInfo: false, materials: false, tags: false, scenes: true }))
    localStorage.setItem('hew.displayBarShown', '1')
  })
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
})

/** Boxes of 1 m, 2 m apart: red, a checkered picture, gold metal, dark
 *  glass before a red wall, and unpainted. */
async function build(page: Page): Promise<void> {
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    g.fillStyle = '#103080'
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = '#f0c020'
    g.fillRect(0, 0, 32, 32)
    g.fillRect(32, 32, 32, 32)
    return Array.from(atob(c.toDataURL('image/png').split(',')[1]), (ch) => ch.charCodeAt(0))
  })
  await page.evaluate((image) => {
    const h = window.__hew_test!
    const box = (x: number, material: string | null) => {
      const id = h.drawBox([x, 0, 0], [x + 1, 1, 0], 1)
      if (material !== null) h.paintObject(id, material)
    }
    const red = h.addMaterial('Red', 200, 20, 20, 255)
    box(0, red)
    box(2, h.addTextureMaterial('Checks', 255, 255, 255, 255, image, 0, 0.5, 0.5))
    // Metal goes through the live API, the one way in to its two factors.
    const api = (method: string, params?: unknown): string => {
      const reply = h.apiDispatch({ method, params })
      if ('error' in reply) throw new Error(`${method}: ${JSON.stringify(reply)}`)
      return JSON.stringify(reply)
    }
    const gold = /mat_[0-9a-z]+/.exec(api('hew.material.create', { name: 'Gold', color: [210, 160, 40, 255] }))![0]
    api('hew.material.set_pbr', { material: gold, metallic: 1, roughness: 0.2 })
    box(4, null)
    api('hew.material.paint', { id: api('hew.query.scene').match(/obj_[0-9a-z]+/g)!.pop(), material: gold })
    box(6, h.addMaterial('Glass', 20, 60, 90, 90))
    box(8, null)
    h.setCamera({ position: [5, -11, 9], target: [5, 0.5, 0.4] })
  }, png)
  await page.waitForTimeout(400)
}

const tops = (page: Page) =>
  page.evaluate(() => [0, 2, 4, 6, 8].map((x) => window.__hew_test!.pixelColorAt([x + 0.4, 0.4, 1]) as { r: number; g: number; b: number }))
const spread = (c: Rgb): number => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)
const far = (a: Rgb, b: Rgb): number => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)

const viewMenu = async (page: Page, item: string): Promise<void> => {
  const bar = page.getByTestId('menu-bar')
  await bar.getByRole('button', { name: 'View' }).click()
  await bar.getByText(item, { exact: true }).click()
}

test('a face with reflections turns into the same clay as a plain one', async ({ page }) => {
  await build(page)
  // Off by default where the browser draws in software, as it does here.
  await page.evaluate(() => window.__hew_test!.setRealisticMaterials(true))
  await page.waitForTimeout(300)
  const lit = await tops(page)
  await viewMenu(page, 'Clay Model')
  await expect.poll(async () => spread((await tops(page))[0])).toBeLessThan(25)
  const clay = await tops(page)
  expect(far(clay[2], clay[0]), 'gold against red, both clay').toBeLessThan(12)
  await page.locator('[data-display-command="toggle-clay"]').click()
  await expect.poll(async () => far((await tops(page))[2], lit[2])).toBeLessThan(6)
})

test('every face is clay, glass only when asked, and the colours come back', async ({ page }) => {
  await build(page)
  const before = await tops(page)
  expect(spread(before[0])).toBeGreaterThan(80)

  await viewMenu(page, 'Clay Model')
  await expect.poll(async () => spread((await tops(page))[0])).toBeLessThan(25)
  const kept = await tops(page)
  // Red, picture, metal and unpainted are one light tone.
  for (const i of [1, 2, 4]) expect(far(kept[i], kept[0])).toBeLessThan(12)
  expect(kept[0].r).toBeGreaterThan(150)
  expect(far(kept[3], before[3])).toBeLessThan(12)

  await page.locator('[data-display-command="toggle-clay-transparent"]').click()
  await expect.poll(async () => { const t = await tops(page); return far(t[3], t[0]) }).toBeLessThan(12)

  await page.locator('[data-display-command="toggle-clay"]').click()
  await expect.poll(async () => far((await tops(page))[0], before[0])).toBeLessThan(6)
  const after = await tops(page)
  after.forEach((c, i) => expect(far(c, before[i])).toBeLessThan(6))
  await expect(page.locator('[data-display-command="toggle-clay-transparent"]')).toBeDisabled()
})

test('a Scene brings the clay view back, one captured without it takes it away', async ({ page }) => {
  await build(page)
  const add = page.getByRole('button', { name: 'Add Scene' }).first()
  await add.click()
  await page.keyboard.press('Enter')
  await viewMenu(page, 'Clay Model')
  await add.click()
  await page.keyboard.press('Enter')
  const clay = page.locator('[data-display-command="toggle-clay"]')
  await expect(clay).toHaveAttribute('aria-pressed', 'true')

  await page.evaluate(() => {
    const h = window.__hew_test!
    h.load(h.save())
  })
  await expect(clay).toHaveAttribute('aria-pressed', 'false')
  await page.getByText('Scene 2', { exact: true }).first().click()
  await expect(clay).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => spread((await tops(page))[0])).toBeLessThan(25)
  await page.getByText('Scene 1', { exact: true }).first().click()
  await expect(clay).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => spread((await tops(page))[0])).toBeGreaterThan(80)
})
