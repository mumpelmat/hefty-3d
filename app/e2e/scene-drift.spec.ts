import { test, expect } from '@playwright/test'

/**
 * A Scene notices at once that the view was turned, and Update keeps the
 * turned view, though the camera glides on for a while after the drag.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

test('a turned view can be saved in the Scene right away, and stays saved', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hew.settings.trayLayout', JSON.stringify({ modelInfo: false, objectInfo: false, materials: false, tags: false, scenes: true })))
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
  await page.evaluate(() => void window.__hew_test!.drawBox([0, 0, 0], [1, 1, 0], 1))
  await page.getByRole('button', { name: 'Add Scene' }).first().click()
  await page.keyboard.press('Enter')
  const row = page.getByTestId('scene-row').first()
  await expect(row).toHaveAttribute('data-drifted', 'false')

  const turn = async (): Promise<void> => {
    await page.mouse.move(500, 380)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(570, 400, { steps: 6 })
    await page.mouse.up({ button: 'middle' })
  }
  const eye = () => page.evaluate(() => window.__hew_test!.getCamera().position)
  await turn()
  await expect(row).toHaveAttribute('data-drifted', 'true', { timeout: 700 })
  await page.getByRole('button', { name: /^Update Scene/ }).click()
  const saved = await eye()
  await expect(row).toHaveAttribute('data-drifted', 'false')
  // It has not glided away from what was saved.
  await page.waitForTimeout(1500)
  await expect(row).toHaveAttribute('data-drifted', 'false')
  // Nine places: the camera's own update rounds the last digits anew.
  ;(await eye()).forEach((v, i) => expect(v).toBeCloseTo(saved[i], 9))

  // Going back from the middle of a glide ends on the Scene.
  await turn()
  await expect(row).toHaveAttribute('data-drifted', 'true', { timeout: 700 })
  await page.getByTestId('scene-state').first().click()
  await page.waitForTimeout(1500)
  await expect(row).toHaveAttribute('data-drifted', 'false')
  ;(await eye()).forEach((v, i) => expect(v).toBeCloseTo(saved[i], 4))
})
