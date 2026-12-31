import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Dragging the corner where two lines of a drawing meet: it lands on the
 *  corner of another shape on the same plane, and lines up level with one. */

type Vec3 = [number, number, number]

async function at(page: Page, w: Vec3, dx = 0, dy = 0): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x + dx, y: box.y + p.y + dy }
}

async function pick(page: Page, name: string): Promise<void> {
  const radio = page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name })
  if ((await radio.count()) > 0) {
    await radio.click()
    return
  }
  // Edit Vertex is not on the tool rail; it lives in the Tools menu.
  await page.getByTestId('menu-bar').getByRole('button', { name: 'Tools' }).click()
  await page.getByText(name, { exact: true }).last().click()
}

const tip = (page: Page) => page.locator('[data-testid="inference-tip"]')

/** Every drawn point, rounded to 0.1 mm, once each. */
async function points(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const h = window.__hew_test!
    const out = new Set<string>()
    for (const id of h.getSketchIds()) {
      const l = h.getSketchLines(id)
      for (let i = 0; i + 2 < l.length; i += 3) out.add([l[i], l[i + 1], l[i + 2]].map((v) => (Math.round(v * 1e4) / 1e4 + 0).toString()).join(','))
    }
    return [...out].sort()
  })
}

async function setup(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [3.5, 2, 12], target: [3.5, 2.001, 0], up: [0, 1, 0], fovDeg: 45 })
    h.drawLineChain([[0, 0, 0], [2, 0, 0], [2, 1.5, 0], [0, 1.5, 0], [0, 0, 0]])
    h.drawLineChain([[5, 2.7, 0], [7, 2.7, 0], [6, 4, 0], [5, 2.7, 0]])
  })
}

for (const tool of ['Move', 'Edit Vertex']) {
  test(`${tool}: a corner lands on another shape's corner`, async ({ page }) => {
    await setup(page)
    await pick(page, tool)
    const from = await at(page, [2, 1.5, 0])
    await page.mouse.move(from.x, from.y)
    await page.mouse.click(from.x, from.y)
    const to = await at(page, [5, 2.7, 0], 3, 3)
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await expect(tip(page)).toContainText('Endpoint')
    await page.mouse.click(to.x, to.y)
    await expect.poll(() => points(page)).not.toContain('2,1.5,0')
    expect(await points(page)).toContain('5,2.7,0')
  })

  test(`${tool}: a corner lines up level with another shape's corner`, async ({ page }) => {
    await setup(page)
    await pick(page, tool)
    const from = await at(page, [2, 1.5, 0])
    await page.mouse.move(from.x, from.y)
    await page.mouse.click(from.x, from.y)
    // Between the shapes, a few pixels off the level of the other's corner.
    const to = await at(page, [3.4, 2.7, 0], 0, 4)
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await expect(tip(page)).toContainText('From Point')
    await page.mouse.click(to.x, to.y)
    await expect.poll(async () => (await points(page)).some((p) => p.endsWith(',2.7,0') && !p.startsWith('5,') && !p.startsWith('7,'))).toBe(true)
  })
}
