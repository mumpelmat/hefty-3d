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

/** A mirrored copy is drawn in one batch with its siblings, with the winding
 *  of its triangles reversed: its faces must still count as facing the
 *  camera, or occlusion draws the whole copy nearly black. */
test('a mirrored component is shaded like the one it mirrors', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hew.ambientOcclusion', '1'))
  await page.goto('/')
  await ready(page)
  const instance = await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [6, -6, 5], target: [1, 1, 1], up: [0, 0, 1], fovDeg: 30 })
    return h.makeComponent([h.drawBox([0, 0, 0], [2, 2, 0], 2)]).instance
  })
  // Selected, an instance is drawn on its own and not in its batch.
  const deselect = () => page.evaluate(() => window.__hew_test!.selectNodes([]))
  const mirrored = () =>
    page.evaluate((id) => {
      const p = window.__hew_test!.getInstancePose(id)!
      return p[0] * (p[5] * p[10] - p[6] * p[9]) - p[1] * (p[4] * p[10] - p[6] * p[8]) + p[2] * (p[4] * p[9] - p[5] * p[8]) < 0
    }, instance)
  await deselect()
  await page.mouse.move(5, 5)
  await expect.poll(() => info(page)).toEqual({ on: true, drawn: true })
  expect(await mirrored()).toBe(false)
  const plain = await centreBrightness(page)

  // Flipped across the plane through its own middle, the cube looks the same.
  await page.evaluate((id) => window.__hew_test!.selectNodes([{ kind: 'instance', id }]), instance)
  await page.getByRole('radio', { name: 'Flip', exact: true }).click()
  const canvas = (await page.locator('canvas').first().boundingBox())!
  const at = await page.evaluate(() => window.__hew_test!.worldToScreen([1, 0.1, 2]))
  await page.mouse.move(canvas.x + at.x - 4, canvas.y + at.y - 4)
  await page.mouse.move(canvas.x + at.x, canvas.y + at.y)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(mirrored).toBe(true)
  await page.getByRole('radio', { name: 'Select', exact: true }).click()
  await deselect()
  await page.mouse.move(5, 5)
  expect(Math.abs((await centreBrightness(page)) - plain)).toBeLessThan(3)
})
