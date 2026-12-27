import { test, expect, type Page } from '@playwright/test'

/**
 * Reflections of the model (Settings ▸ View ▸ Reflections): a flat mirror
 * shows what stands in front of it, a round one what is around it, and
 * turning them off leaves the studio.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

type Rgb = { r: number; g: number; b: number }

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
})

/** A mirror on the wall (y = 2), a red box in front of it, seen from the
 *  front, and a chrome post to the side. */
async function build(page: Page): Promise<void> {
  await page.evaluate(() => {
    const h = window.__hew_test!
    const api = (method: string, params?: unknown): string => {
      const reply = h.apiDispatch({ method, params })
      if ('error' in reply) throw new Error(`${method}: ${JSON.stringify(reply)}`)
      return JSON.stringify(reply)
    }
    const material = (name: string, color: number[], metallic: number, roughness: number): string => {
      const id = /mat_[0-9a-z]+/.exec(api('hew.material.create', { name, color }))![0]
      if (metallic > 0) api('hew.material.set_pbr', { material: id, metallic, roughness })
      return id
    }
    const paint = (id: string): void => void api('hew.material.paint', { id: api('hew.query.scene').match(/obj_[0-9a-z]+/g)!.pop(), material: id })
    h.drawBox([-3, 2, 0], [3, 2.1, 0], 3)
    paint(material('Mirror', [255, 255, 255, 255], 1, 0))
    h.drawBox([-0.5, 0, 0], [0.5, 1, 0], 1)
    paint(material('Red', [200, 20, 20, 255], 0, 1))
    const circle = api('hew.sketch.draw_circle', { plane: { ground: true }, center: [2, 0.5, 0], radius: 0.4, segments: 64 })
    api('hew.solid.extrude', { region: /rgn_[0-9a-z_]+/.exec(circle)![0], distance: 1 })
    paint(material('Chrome', [240, 240, 240, 255], 1, 0.02))
    h.setRealisticMaterials(true)
    h.setReflections({ scene: true, quality: 'high', mirrors: 3, depth: 1, reach: 0 })
    h.setCamera({ position: [0, -6, 4], target: [0, 1, 0.8] })
  })
}

/** Where on the mirror the eye sees the middle of the box's back. */
const onMirror: [number, number, number] = (() => {
  const image = [0, 3, 0.5]
  const eye = [0, -6, 4]
  const t = (2 - eye[1]) / (image[1] - eye[1])
  // A little beside the middle, where the blue axis is drawn.
  return [0.25, 2, eye[2] + (image[2] - eye[2]) * t]
})()

const pixel = (page: Page, at: [number, number, number]): Promise<Rgb> =>
  page.evaluate((p) => window.__hew_test!.pixelColorAt(p) as { r: number; g: number; b: number }, at)
const redness = (c: Rgb): number => c.r - (c.g + c.b) / 2

test('a flat mirror shows the box in front of it, and the studio when that is turned off', async ({ page }) => {
  await build(page)
  await expect.poll(async () => redness(await pixel(page, onMirror))).toBeGreaterThan(60)
  expect((await page.evaluate(() => window.__hew_test!.reflectionInfo())).mirrors).toBeGreaterThan(0)

  await page.evaluate(() => window.__hew_test!.setReflections({ scene: false }))
  await expect.poll(async () => Math.abs(redness(await pixel(page, onMirror)))).toBeLessThan(10)

  // It fades with the reach: the box stands 1 m from the mirror.
  await page.evaluate(() => window.__hew_test!.setReflections({ scene: true, reach: 2 }))
  await expect.poll(async () => redness(await pixel(page, onMirror))).toBeGreaterThan(60)
})

test('a round mirror picks up the box beside it once the model rests', async ({ page }) => {
  await build(page)
  // Level with the box, so what the post reflects is not the ground.
  await page.evaluate(() => window.__hew_test!.setCamera({ position: [0, -6, 0.6], target: [0.5, 1, 0.5] }))
  // The post's side toward the box.
  const side: [number, number, number] = [2 - 0.4 * Math.cos(0.68), 0.5 - 0.4 * Math.sin(0.68), 0.5]
  await expect
    .poll(async () => {
      await page.evaluate(() => window.__hew_test!.redraw())
      return redness(await pixel(page, side))
    }, { timeout: 10_000 })
    .toBeGreaterThan(40)
})
