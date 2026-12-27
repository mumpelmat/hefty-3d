import { test, expect, type Page } from '@playwright/test'
import { buildViewProjection, worldToPagePixel, type CameraParams } from './helpers/projectWorldToScreen'

/** The rail's Eyedropper and 3D Text rows. */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

const CAMERA: CameraParams = { position: { x: 2, y: -7, z: 7 }, target: { x: 2, y: 0.5, z: 0 }, up: { x: 0, y: 0, z: 1 }, fovDeg: 45, near: 0.1, far: 1000 }
type Rgb = { r: number; g: number; b: number }

async function at(page: Page, x: number, y: number, z: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const rect = { left: box.x, top: box.y, width: box.width, height: box.height }
  return worldToPagePixel({ x, y, z }, buildViewProjection(CAMERA, rect.width / rect.height), rect)!
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
})

test('picks a material up from one box, and Paint puts it on another', async ({ page }) => {
  await page.evaluate((c) => {
    const h = window.__hew_test!
    h.paintObject(h.drawBox([0, 0, 0], [1, 1, 0], 1), h.addMaterial('Red', 200, 20, 20, 255))
    h.drawBox([3, 0, 0], [4, 1, 0], 1)
    h.setCamera({ position: [c.position.x, c.position.y, c.position.z], target: [c.target.x, c.target.y, c.target.z] })
  }, CAMERA)
  const rail = page.getByRole('radiogroup', { name: 'Tools' })
  await rail.getByRole('radio', { name: 'Eyedropper' }).click()
  const red = await at(page, 0.5, 0.5, 1)
  await page.mouse.move(red.x, red.y)
  await expect(page.getByText('Red', { exact: true }).first()).toBeVisible()
  await page.mouse.click(red.x, red.y)
  await expect(rail.getByRole('radio', { name: 'Paint' })).toBeChecked()
  const plain = await at(page, 3.5, 0.5, 1)
  await page.mouse.click(plain.x, plain.y)
  await expect.poll(async () => {
    const c = await page.evaluate(() => window.__hew_test!.pixelColorAt([3.5, 0.5, 1]) as Rgb)
    return c.r - c.g
  }).toBeGreaterThan(80)
})

test('I takes the Eyedropper, and 3D Text sits among the drawing tools', async ({ page }) => {
  await page.locator('canvas').first().hover()
  await page.keyboard.press('i')
  const rail = page.getByRole('radiogroup', { name: 'Tools' })
  await expect(rail.getByRole('radio', { name: 'Eyedropper' })).toBeChecked()
  await rail.getByRole('button', { name: '3D Text…' }).click()
  await expect(page.getByRole('dialog', { name: /3D Text/ })).toBeVisible()
})
