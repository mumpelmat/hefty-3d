import { test, expect, type Page } from '@playwright/test'
import { inferenceChip } from './helpers/inferenceChip'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Inside an opened solid a click selects one of its edges or faces, and a
 *  double-click takes the edges that go with it. They show as selected and
 *  cannot be deleted, which the app says before anyone tries. */

type Vec3 = [number, number, number]
const TOP: Vec3 = [1, 1.2, 1]
const EDGE: Vec3 = [1, 0, 1]
const CORNER: Vec3 = [2, 0, 1]

async function boot(page: Page): Promise<string> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const id = await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [4, -6, 6], target: [1, 1, 0.5], up: [0, 0, 1], fovDeg: 40 })
    return h.drawBox([0, 0, 0], [2, 2, 0], 1)
  })
  await page.keyboard.press('Space')
  return id
}

async function at(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

async function click(page: Page, w: Vec3, clickCount = 1): Promise<void> {
  const p = await at(page, w)
  await page.mouse.move(p.x - 3, p.y - 3)
  await page.mouse.move(p.x, p.y)
  await page.mouse.click(p.x, p.y, { clickCount })
  await page.waitForTimeout(600)
}

const parts = (page: Page) => page.evaluate(() => window.__hew_test!.getSelectedParts().map((p) => p.kind))
const nodes = (page: Page) => page.evaluate(() => window.__hew_test!.getSelection().map((s) => s.kind))

test('a click takes an edge or a face, a double-click what goes with it, Escape lets go before it closes', async ({ page }, info) => {
  await boot(page)
  // Closed, the click takes the whole solid.
  await click(page, TOP)
  expect(await nodes(page)).toEqual(['object'])
  expect(await parts(page)).toEqual([])

  await click(page, TOP, 2)
  await click(page, TOP)
  expect(await parts(page)).toEqual(['solid-face'])
  expect(await nodes(page)).toEqual([])
  // The chip hides on a click and comes back with the pointer.
  const near = await at(page, TOP)
  await page.mouse.move(near.x + 4, near.y + 4)
  await expect.poll(() => inferenceChip(page)).toBe('Face')
  await page.screenshot({ path: info.outputPath('face.png') })

  await click(page, EDGE)
  expect(await parts(page)).toEqual(['solid-edge'])
  await click(page, CORNER)
  expect(await parts(page)).toEqual(['solid-edge'])

  // An edge with the two edges at each of its ends; a face with its four.
  await click(page, EDGE, 2)
  expect(await parts(page)).toEqual(Array(5).fill('solid-edge'))
  await page.screenshot({ path: info.outputPath('edges.png') })
  await click(page, TOP, 2)
  expect(await parts(page)).toEqual(['solid-face', ...Array(4).fill('solid-edge')])

  // Shift adds, and takes away again.
  await click(page, TOP)
  await page.keyboard.down('Shift')
  await click(page, EDGE)
  expect(await parts(page)).toEqual(['solid-face', 'solid-edge'])
  await click(page, TOP)
  expect(await parts(page)).toEqual(['solid-edge'])
  await page.keyboard.up('Shift')

  await page.keyboard.press('Escape')
  expect(await parts(page)).toEqual([])
  // Still open: a click takes the face, not the solid.
  await click(page, TOP)
  expect(await parts(page)).toEqual(['solid-face'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await click(page, TOP)
  expect(await nodes(page)).toEqual(['object'])
})

test('Delete is off for them, with the reason in sight, and the solid stays as it is', async ({ page }) => {
  const id = await boot(page)
  const hash = await page.evaluate(() => window.__hew_test!.getModelStateHash())
  await click(page, TOP, 2)
  await click(page, TOP)
  await expect(page.getByTestId('solid-part-hint')).toContainText("can't be deleted")
  await page.getByTestId('menu-bar').getByText('Edit', { exact: true }).click()
  // A press on the greyed row does nothing and leaves the menu open.
  const row = page.getByTestId('menu-bar').getByText('Delete', { exact: true })
  await row.click()
  await expect(row).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Delete')
  expect(await page.evaluate(() => window.__hew_test!.getModelStateHash())).toBe(hash)
  expect(await page.evaluate(() => window.__hew_test!.getObjectCount())).toBe(1)
  await expect(page.getByTestId('toast')).toHaveCount(0)
  expect(id).not.toBe('')
})

test('an edge or face that an undo takes away leaves the selection', async ({ page }) => {
  const id = await boot(page)
  await page.evaluate((id) => {
    const h = window.__hew_test!
    const top = h.pickFace([1.5, 1.5, 5], [0, 0, -1])!
    h.imprintCircleOnFace(id, top.face, [1, 1, 1], 0.4)
    const disk = h.pickFace([1, 1, 5], [0, 0, -1])!
    h.pushPull(id, disk.face, 0.5)
  }, id)
  await click(page, [1.5, 1.7, 1], 2)
  await click(page, [1, 1, 1.5])
  expect(await parts(page)).toEqual(['solid-face'])
  // The circle's face outlives the push, and goes with the circle.
  await page.evaluate(() => {
    window.__hew_test!.undo()
    window.__hew_test!.undo()
  })
  await expect.poll(() => parts(page)).toEqual([])
})
