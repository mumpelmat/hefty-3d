import { expect, type Page } from '@playwright/test'

/** Opens a group for editing, far from the origin: with nothing selected the
 *  contextual dock shows only there. */
export async function openGroup(page: Page): Promise<void> {
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.selectObjects([h.drawBox([40, 40, 0], [41, 41, 0], 1), h.drawBox([42, 40, 0], [43, 41, 0], 1)])
  })
  await page.locator('.hew-dock').getByRole('button', { name: 'Group', exact: true }).click()
  await page.waitForFunction(() => window.__hew_test!.getSelection()[0]?.kind === 'group')
  await page.locator('.hew-dock').getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.hew-dock').getByRole('button', { name: 'Isolate' })).toBeVisible()
  await page.evaluate(() => window.__hew_test!.selectObjects([]))
  await expect(page.locator('.hew-dock')).toContainText('DRAW')
}
