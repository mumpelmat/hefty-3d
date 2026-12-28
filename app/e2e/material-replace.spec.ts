import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** Deleting a material the model wears can put another in its place, in one
 *  undo step. */

interface Made { box: string; face: string; instance: string; brick: string; oak: string }

async function setup(page: Page): Promise<Made> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const made = await page.evaluate(() => {
    const h = window.__hew_test!
    const brick = h.addMaterial('Brick', 180, 60, 40, 255)
    const oak = h.addMaterial('Oak', 200, 160, 90, 255)
    const box = h.drawBox([0, 0, 0], [2, 2, 0], 1)
    const { instance } = h.makeComponent([h.drawBox([4, 0, 0], [6, 2, 0], 1)])
    const face = h.pickFace([1, 1, 20], [0, 0, -1])!.face
    h.paintFace(box, face, brick)
    h.paintInstance(instance, brick)
    return { box, face, instance, brick, oak }
  })
  if (!(await page.getByTitle('Default (unpainted)').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Materials', exact: true }).click()
  }
  return made
}

const worn = (page: Page, m: Made) =>
  page.evaluate((m) => {
    const h = window.__hew_test!
    return { face: h.getFaceMaterial(m.box, m.face)!.face, instance: h.getInstanceMaterial(m.instance) }
  }, m)

test('the material chosen takes the place of the deleted one everywhere, and one Undo brings it back', async ({ page }) => {
  const m = await setup(page)
  const depth = await page.evaluate(() => window.__hew_test!.getUndoDepth())
  await page.getByRole('button', { name: 'Delete material Brick' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete material?' })
  await dialog.getByLabel('Material to use instead').selectOption({ label: 'Oak' })
  await dialog.getByRole('button', { name: 'Replace and Delete' }).click()
  expect(await worn(page, m)).toEqual({ face: m.oak, instance: m.oak })
  await expect(page.getByTitle('Brick', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => window.__hew_test!.getUndoDepth())).toBe(depth + 1)
  await page.evaluate(() => window.__hew_test!.undo())
  expect(await worn(page, m)).toEqual({ face: m.brick, instance: m.brick })
  await expect(page.getByTitle('Brick', { exact: true })).toBeVisible()
})

test('asking changes nothing, and without the box what wore it is unpainted', async ({ page }) => {
  const m = await setup(page)
  const hash = await page.evaluate(() => window.__hew_test!.getModelStateHash())
  const depth = await page.evaluate(() => window.__hew_test!.getUndoDepth())
  await page.getByRole('button', { name: 'Delete material Brick' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete material?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(await page.evaluate(() => window.__hew_test!.getModelStateHash())).toBe(hash)
  expect(await page.evaluate(() => window.__hew_test!.getUndoDepth())).toBe(depth)
  await page.getByRole('button', { name: 'Delete material Brick' }).click()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  expect(await worn(page, m)).toEqual({ face: null, instance: null })
})

test('a material on a locked solid says so before the click', async ({ page }) => {
  const m = await setup(page)
  await page.evaluate((id) => window.__hew_test!.selectNodes([{ kind: 'object', id }]), m.box)
  await page.getByTestId('menu-bar').getByRole('button', { name: 'Object', exact: true }).click()
  await page.getByText('Lock', { exact: true }).click()
  await page.getByRole('button', { name: 'Delete material Brick' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete material?' })
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled()
})
