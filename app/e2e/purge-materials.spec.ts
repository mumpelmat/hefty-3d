import { test, expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

const unused = (page: Page): Promise<string[]> => page.evaluate(() => window.__hew_test!.unusedMaterials())

test('the Materials section purges what nothing wears, in one undo step', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  const { onDeleted, inUnusedComponent, stray } = await page.evaluate(() => {
    const h = window.__hew_test!
    const [worn, onDeleted, inUnusedComponent, stray] = ['Worn', 'On deleted', 'In unused component', 'Stray'].map(
      (name, i) => h.addMaterial(name, 40 * i, 90, 120, 255),
    )
    const box = (x: number, material: string) => {
      const id = h.drawBox([x, 0, 0], [x + 1, 1, 0], 1)
      h.paintObject(id, material)
      return id
    }
    box(0, worn)
    const gone = box(3, onDeleted)
    const { instance } = h.makeComponent([box(6, inUnusedComponent)])
    h.selectNodes([{ kind: 'object', id: gone }, { kind: 'instance', id: instance }])
    return { onDeleted, inUnusedComponent, stray }
  })
  await expect(page.getByText('2 selected')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect.poll(() => unused(page)).toEqual([onDeleted, inUnusedComponent, stray])

  // What an unused component wears is for the Components section's purge.
  const button = page.getByRole('button', { name: 'Purge unused materials…' })
  await button.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 materials: On deleted, Stray')
  await dialog.getByRole('button', { name: 'Purge', exact: true }).click()
  await expect(page.getByText('Purged 2 materials.')).toBeVisible()
  expect(await unused(page)).toEqual([inUnusedComponent])

  await button.click()
  await expect(page.getByText('Nothing to purge.')).toBeVisible()

  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => unused(page)).toEqual([onDeleted, inUnusedComponent, stray])
})
