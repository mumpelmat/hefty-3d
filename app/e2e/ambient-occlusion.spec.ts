import { test, expect, type Page } from '@playwright/test'

/**
 * View ▸ Ambient Occlusion: off until turned on, kept across launches,
 * drawn only in the Shaded render mode, and switched from the View menu
 * and the display bar alike.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
}

const info = (page: Page) => page.evaluate(() => window.__hew_test!.getAmbientOcclusionInfo())
const btn = (page: Page, command: string) => page.locator(`[data-display-command="${command}"]`)

/** Mean brightness of the viewport's centre, from a screenshot (the
 *  canvas keeps no drawing buffer to read back). */
async function centreBrightness(page: Page): Promise<number> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const canvas = page.locator('canvas').first()
  const png = (await canvas.screenshot()).toString('base64')
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const x0 = Math.floor(img.width * 0.3)
    const y0 = Math.floor(img.height * 0.3)
    const d = ctx.getImageData(x0, y0, Math.floor(img.width * 0.4), Math.floor(img.height * 0.4)).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2]
    return sum / ((d.length / 4) * 3)
  }, png)
}

test('View ▸ Ambient Occlusion darkens the corners in the Shaded view and is kept across launches', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('ao-booted') === null) {
      localStorage.setItem('hew.displayBarShown', '1')
      localStorage.setItem('hew.ambientOcclusion', '0')
      sessionStorage.setItem('ao-booted', '1')
    }
  })
  await page.goto('/')
  await ready(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    // Two walls in an L around a low slab: inside corners to shade.
    h.drawBox([0, 2.4, 0], [3, 3, 0], 2)
    h.drawBox([0, 0, 0], [0.6, 2.4, 0], 2)
    h.drawBox([0.6, 0, 0], [3, 2.4, 0], 0.3)
    h.setCamera({ position: [6, -4, 4], target: [1.2, 1.5, 0.6], up: [0, 0, 1], fovDeg: 45 })
  })
  expect(await info(page)).toEqual({ on: false, drawn: false })
  const plain = await centreBrightness(page)

  await btn(page, 'toggle-ambient-occlusion').click()
  await expect(btn(page, 'toggle-ambient-occlusion')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => info(page)).toEqual({ on: true, drawn: true })
  const shaded = await centreBrightness(page)
  expect(shaded).toBeLessThan(plain - 0.5)

  // X-ray has no solid faces to occlude: AO stays on but is not drawn.
  await btn(page, 'toggle-xray').click()
  await expect.poll(() => info(page)).toEqual({ on: true, drawn: false })
  await btn(page, 'display-shaded').click()
  await expect.poll(() => info(page)).toEqual({ on: true, drawn: true })

  // Kept across a reload; the View menu shows it checked.
  await page.reload()
  await ready(page)
  await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [1, 1, 0], 1))
  await expect.poll(() => info(page)).toEqual({ on: true, drawn: true })
  await page.getByRole('button', { name: /^view$/i }).click()
  const item = page.getByText('Ambient Occlusion').first()
  expect(await item.evaluate((e) => e.closest('div')?.textContent ?? '')).toContain('✓')
  await item.click()
  await expect.poll(() => info(page)).toEqual({ on: false, drawn: false })
})
