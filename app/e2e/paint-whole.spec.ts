import { test, expect, type Page } from '@playwright/test'
import { materialTile } from './helpers/materials'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Paint colors what a click would select. The faces of a solid take paint
 *  one by one once the solid is open. */

type Vec3 = [number, number, number]

async function point(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

async function click(page: Page, w: Vec3, clickCount = 1): Promise<void> {
  const p = await point(page, w)
  await page.mouse.move(p.x, p.y)
  await page.mouse.click(p.x, p.y, { clickCount })
  await page.waitForTimeout(200)
}

async function setup(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() =>
    window.__hew_test!.setCamera({ position: [5, -10, 14], target: [5, 2, 0], up: [0, 0, 1], fovDeg: 45 }))
}

/** Take the Paint tool with a fresh material and return its id. */
async function paintWith(page: Page, name: string, c: Vec3): Promise<string> {
  const id = await page.evaluate(([n, c]) => window.__hew_test!.addMaterial(n, c[0], c[1], c[2], 255), [name, c] as const)
  const swatch = materialTile(page, name)
  if (!(await swatch.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Materials', exact: true }).click()
  await swatch.click()
  return id
}

const base = (page: Page, w: Vec3) =>
  page.evaluate((w) => {
    const h = window.__hew_test!
    const hit = h.pickFace([w[0], w[1], 20], [0, 0, -1])!
    return h.getFaceMaterial(hit.object, hit.face)!
  }, w)

test('a click paints a whole solid, also over faces painted before, in one undo step', async ({ page }) => {
  await setup(page)
  const box = await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [2, 2, 0], 1))
  const old = await page.evaluate(() => window.__hew_test!.addMaterial('Old', 30, 30, 220, 255))
  await page.evaluate(([box, old]) => {
    const h = window.__hew_test!
    h.paintFace(box, h.pickFace([1, 1, 20], [0, 0, -1])!.face, old)
  }, [box, old] as const)
  const red = await paintWith(page, 'Red', [220, 40, 40])
  await expect(page.getByText(/Click something to paint all of it/)).toBeVisible()
  const depth = await page.evaluate(() => window.__hew_test!.getUndoDepth())
  await click(page, [1, 1, 1])
  expect(await base(page, [1, 1, 1])).toMatchObject({ face: null, objectDefault: red })
  expect(await page.evaluate(() => window.__hew_test!.getUndoDepth())).toBe(depth + 1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await base(page, [1, 1, 1])).face).toBe(old)
})

test('a click on a group paints its solids and its placements, and what is hovered is outlined', async ({ page }) => {
  await setup(page)
  const ids = await page.evaluate(() => {
    const h = window.__hew_test!
    const a = h.drawBox([0, 0, 0], [2, 2, 0], 1)
    const comp = h.makeComponent([h.drawBox([3, 0, 0], [5, 2, 0], 1)])
    const outside = h.drawBox([7, 0, 0], [9, 2, 0], 1)
    h.groupNodes([{ kind: 'object', id: a }, { kind: 'instance', id: comp.instance }])
    return { solid: a, instance: comp.instance, outside }
  })
  const red = await paintWith(page, 'Red', [220, 40, 40])
  const over = await point(page, [1, 1, 1])
  await page.mouse.move(over.x, over.y)
  await expect.poll(() => page.evaluate(() => window.__hew_test!.getHoverHighlight())).toMatchObject({ objects: [ids.solid], instances: [ids.instance] })
  await click(page, [1, 1, 1])
  expect((await base(page, [1, 1, 1])).objectDefault).toBe(red)
  expect(await page.evaluate((i) => window.__hew_test!.getInstanceMaterial(i), ids.instance)).toBe(red)
  expect((await base(page, [8, 1, 1])).objectDefault).toBeNull()
  // A solid beside the group is a thing of its own.
  const beside = await point(page, [8, 1, 1])
  await page.mouse.move(beside.x, beside.y)
  await expect.poll(() => page.evaluate(() => window.__hew_test!.getHoverHighlight())).toMatchObject({ objects: [ids.outside], instances: [] })
})

test('an open solid takes paint face by face', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [2, 2, 0], 1))
  await page.keyboard.press('Space')
  await click(page, [1, 1, 1], 2)
  const red = await paintWith(page, 'Red', [220, 40, 40])
  await expect(page.getByText(/Click a face to paint it with the current material/)).toBeVisible()
  await click(page, [1, 1, 1])
  expect(await base(page, [1, 1, 1])).toMatchObject({ face: red, objectDefault: null })
})

test('Ctrl/Cmd-click in a group paints the one solid under it', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.groupNodes([{ kind: 'object', id: h.drawBox([0, 0, 0], [2, 2, 0], 1) }, { kind: 'object', id: h.drawBox([3, 0, 0], [5, 2, 0], 1) }])
  })
  const red = await paintWith(page, 'Red', [220, 40, 40])
  await page.keyboard.down('ControlOrMeta')
  await click(page, [1, 1, 1])
  await page.keyboard.up('ControlOrMeta')
  expect((await base(page, [1, 1, 1])).objectDefault).toBe(red)
  expect((await base(page, [4, 1, 1])).objectDefault).toBeNull()
})
