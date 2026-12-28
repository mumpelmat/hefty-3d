import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** What is painted keeps its material when it is opened, and what stands
 *  around it stays opaque. */

type Vec3 = [number, number, number]

/** The color drawn at a world point, as the page shows it. */
async function colorAt(page: Page, w: Vec3): Promise<[number, number, number]> {
  const at = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  const box = (await page.locator('canvas').first().boundingBox())!
  const png = await page.screenshot({ clip: { x: Math.round(box.x + at.x), y: Math.round(box.y + at.y), width: 1, height: 1 } })
  return page.evaluate(async (b64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const c = new OffscreenCanvas(1, 1).getContext('2d')!
    c.drawImage(image, 0, 0)
    const d = c.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2]] as [number, number, number]
  }, png.toString('base64'))
}

const red = ([r, g, b]: [number, number, number]): boolean => r > 150 && r > g + 80 && r > b + 80

async function open(page: Page, w: Vec3): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const at = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  await page.mouse.click(box.x + at.x, box.y + at.y, { clickCount: 2 })
  await page.waitForTimeout(300)
  // Off the model: no hover highlight on what is read next.
  await page.mouse.move(box.x + 5, box.y + box.height - 60)
  await page.waitForTimeout(200)
}

async function setup(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
}

const VIEW = { position: [4, -12, 14] as Vec3, target: [4, 2, 0] as Vec3, up: [0, 0, 1] as Vec3, fovDeg: 40 }

test('a painted component keeps its material when it is opened, level by level', async ({ page }) => {
  await setup(page)
  await page.evaluate((view) => {
    const h = window.__hew_test!
    const m = h.addMaterial('Red', 220, 40, 40, 255)
    const inner = h.makeComponent([h.drawBox([0, 0, 0], [2, 2, 0], 1)])
    h.selectNodes([{ kind: 'instance', id: inner.instance }, { kind: 'object', id: h.drawBox([0, 3, 0], [2, 5, 0], 1) }])
    h.setCamera(view)
    ;(window as unknown as { red: string }).red = m
  }, VIEW)
  await page.getByTestId('menu-bar').getByRole('button', { name: 'Object', exact: true }).click()
  await page.getByText('Make Component', { exact: true }).click()
  await page.waitForTimeout(200)
  const outer = await page.evaluate(() => window.__hew_test!.getSelection()[0].id)
  await page.evaluate((id) => window.__hew_test!.paintInstance(id, (window as unknown as { red: string }).red), outer)
  await page.keyboard.press('Space')
  const nested: Vec3 = [1, 1, 1]
  const solid: Vec3 = [1, 4, 1]
  await expect.poll(async () => red(await colorAt(page, nested))).toBe(true)

  await open(page, nested)
  expect(await page.evaluate(() => window.__hew_test!.getExplodeSessionInstance())).not.toBeNull()
  expect(red(await colorAt(page, solid)), 'a solid of the open component').toBe(true)
  expect(red(await colorAt(page, nested)), 'a component inside it').toBe(true)

  await open(page, nested)
  expect(red(await colorAt(page, nested)), 'the inner solid once it is open too').toBe(true)
})

test('what surrounds an open group stays opaque', async ({ page }) => {
  await setup(page)
  await page.evaluate((view) => {
    const h = window.__hew_test!
    const blue = h.addMaterial('Blue', 30, 60, 220, 255)
    const red = h.addMaterial('Red', 220, 40, 40, 255)
    // The right half of a blue block hides a red one behind it; the group stands beside them.
    h.paintObject(h.drawBox([6.2, 3, 0], [7, 5, 0], 2), red)
    h.paintObject(h.drawBox([5, 0, 0], [7, 2, 0], 2), blue)
    h.groupNodes([{ kind: 'object', id: h.drawBox([0, 0, 0], [2, 2, 0], 1) }, { kind: 'object', id: h.drawBox([0, 3, 0], [2, 5, 0], 1) }])
    h.setCamera({ ...view, position: [4, -14, 4] })
  }, VIEW)
  await page.waitForTimeout(300)
  const clear: Vec3 = [5.4, 0, 1.2]
  const covering: Vec3 = [6.2, 0, 1.2]
  const before = await colorAt(page, covering)
  await open(page, [1, 0, 0.5])
  const after = await colorAt(page, covering)
  // It went back a little ...
  expect(Math.max(...after.map((c, i) => Math.abs(c - before[i])))).toBeGreaterThan(15)
  // ... and nothing behind it shows through.
  const beside = await colorAt(page, clear)
  after.forEach((c, i) => expect(Math.abs(c - beside[i]), `channel ${i} of ${after} and ${beside}`).toBeLessThanOrEqual(3))
})
