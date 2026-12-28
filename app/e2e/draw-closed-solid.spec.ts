import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** A shape drawn on a closed solid is a drawing of its own on that face's
 *  plane. It splits the face once the solid is open, or with Settings ▸
 *  Editing ▸ Draw directly on closed solids. */

type Vec3 = [number, number, number]

async function point(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

async function click(page: Page, w: Vec3, clickCount = 1): Promise<void> {
  const p = await point(page, w)
  await page.mouse.move(p.x - 3, p.y - 3)
  await page.mouse.move(p.x, p.y)
  await page.mouse.click(p.x, p.y, { clickCount })
  await page.waitForTimeout(200)
}

async function setup(page: Page, direct = false): Promise<string> {
  if (direct) await page.addInitScript(() => localStorage.setItem('hew.settings.drawOnClosedSolids', 'true'))
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const id = await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [6, -8, 9], target: [2, 2, 1], up: [0, 0, 1], fovDeg: 45 })
    return h.drawBox([0, 0, 0], [4, 4, 0], 1)
  })
  return id
}

/** A rectangle on the box's top, and a face's count of the solid after it. */
async function rectangleOnTop(page: Page): Promise<void> {
  await page.keyboard.press('r')
  await click(page, [1, 1, 1])
  await click(page, [3, 3, 1])
}

/** The solids, what is drawn into this one's faces, and its volume. */
const state = (page: Page, box: string) =>
  page.evaluate((box) => {
    const h = window.__hew_test!
    return {
      objects: h.getObjectCount(),
      drawnInto: h.getSketchIds().filter((s) => h.getSketchOwnerObject(s) === box).length + JSON.stringify(h.getImprints(box)).length,
      free: h.getSketchIds().filter((s) => h.getSketchOwnerObject(s) === null).length,
      volume: h.getObjectVolume(box),
    }
  }, box)

test('a rectangle on a closed solid leaves it whole, and Push/Pull makes a solid of it', async ({ page }) => {
  const box = await setup(page)
  const before = await state(page, box)
  await rectangleOnTop(page)
  expect(await state(page, box)).toEqual({ ...before, free: before.free + 1 })

  await page.keyboard.press('p')
  await click(page, [2, 2, 1])
  const up = await point(page, [2, 2, 2])
  await page.mouse.move(up.x, up.y, { steps: 5 })
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const after = await state(page, box)
  expect(after.objects).toBe(2)
  expect(after.volume).toBeCloseTo(before.volume, 6)
})

test('in an open solid a rectangle splits the face', async ({ page }) => {
  const box = await setup(page)
  const before = await state(page, box)
  await page.keyboard.press('Space')
  await click(page, [2, 2, 1], 2)
  await rectangleOnTop(page)
  const after = await state(page, box)
  expect(after.drawnInto).toBeGreaterThan(before.drawnInto)
  expect(after.free).toBe(before.free)
})

test('the setting draws on closed solids at once', async ({ page }) => {
  const box = await setup(page, true)
  const before = await state(page, box)
  await rectangleOnTop(page)
  const after = await state(page, box)
  expect(after.drawnInto).toBeGreaterThan(before.drawnInto)
  expect(after.free).toBe(before.free)
})

test('opening a group that holds one solid opens the solid', async ({ page }) => {
  const box = await setup(page)
  await page.evaluate((box) => window.__hew_test!.groupNodes([{ kind: 'object', id: box }]), box)
  await page.keyboard.press('Space')
  await click(page, [2, 2, 1], 2)
  const before = await state(page, box)
  await rectangleOnTop(page)
  expect((await state(page, box)).drawnInto).toBeGreaterThan(before.drawnInto)
})

test('in a group of two solids a closed one is left alone', async ({ page }) => {
  const box = await setup(page)
  await page.evaluate((box) => {
    const h = window.__hew_test!
    h.groupNodes([{ kind: 'object', id: box }, { kind: 'object', id: h.drawBox([5, 0, 0], [6, 1, 0], 1) }])
  }, box)
  await page.keyboard.press('Space')
  await click(page, [2, 2, 1], 2)
  const before = await state(page, box)
  await rectangleOnTop(page)
  const after = await state(page, box)
  expect(after.drawnInto).toBe(before.drawnInto)
  expect(after.free).toBe(before.free + 1)
})
