import { test, expect, type Page } from './helpers/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/**
 * Object Info > Always face camera: a flat figure, 1 m wide and 0.1 m deep,
 * turns its front to the viewer. What the canvas shows and what a pick hits
 * follow the view; the saved pose never does.
 */

type Vec3 = [number, number, number]

async function setup(page: Page): Promise<{ instance: string; component: string }> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  return page.evaluate(() => {
    const h = window.__hew_test!
    return h.makeComponent([h.drawBox([0, 0, 0], [1, 0.1, 0], 1.8)])
  })
}

const look = (page: Page, position: Vec3): Promise<void> =>
  page.evaluate((p) => window.__hew_test!.setCamera({ position: p, target: [0, 0, 0.9] }), position)

/** Whether a level ray from the viewer through `at` hits the figure. */
const hits = (page: Page, eye: Vec3, at: Vec3): Promise<boolean> =>
  page.evaluate(([e, a]) => {
    const d: [number, number, number] = [a[0] - e[0], a[1] - e[1], a[2] - e[2]]
    return window.__hew_test!.pickFace(e, d) !== null
  }, [eye, at] as [Vec3, Vec3])

const drawnAt = (page: Page, at: Vec3): Promise<string> =>
  page.evaluate((a) => JSON.stringify(window.__hew_test!.pixelColorAt(a)), at)

test('the figure turns to the viewer, is picked where it is seen, and keeps its pose', async ({ page }) => {
  const { instance, component } = await setup(page)
  const eye: Vec3 = [8, 0, 0.9]
  // Seen from the side the figure is a 0.1 m sliver; turned, its 1 m width
  // runs along Y, to the viewer's right.
  await look(page, eye)
  const beside: Vec3 = [0, 0.6, 0.9]
  const bare = await drawnAt(page, beside)
  expect(await hits(page, eye, beside)).toBe(false)
  const saved = await page.evaluate((i) => window.__hew_test!.getInstancePose(i), instance)

  await page.evaluate((i) => window.__hew_test!.selectNodes([{ kind: 'instance', id: i }]), instance)
  await page.getByTestId('object-info-faces-camera').getByRole('checkbox').check()
  await page.evaluate(() => window.__hew_test!.selectNodes([]))
  await expect.poll(() => hits(page, eye, beside)).toBe(true)
  expect(await drawnAt(page, beside)).not.toBe(bare)

  // From the front it stands as it was saved, and the place beside is free.
  const front: Vec3 = [0, -8, 0.9]
  await look(page, front)
  await expect.poll(() => hits(page, front, [0.6, 0, 0.9])).toBe(true)
  await look(page, eye)
  await expect.poll(() => hits(page, eye, beside)).toBe(true)
  expect(await page.evaluate((i) => window.__hew_test!.getInstancePose(i), instance)).toEqual(saved)

  // One undo step, and looking around added none.
  await page.evaluate(() => window.__hew_test!.undo())
  expect(await page.evaluate((i) => window.__hew_test!.getInstanceViewPose(i), instance)).toEqual(saved)
  await expect.poll(() => hits(page, eye, beside)).toBe(false)
  expect(await drawnAt(page, beside)).toBe(bare)
  expect(component).not.toBe('')
})

test('a figure drawn away from the origin turns where it stands', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    const { component } = h.makeComponent([h.drawBox([6, -4, 0], [7, -3.9, 0], 1.8)])
    h.setComponentFacesCamera(component, true)
  })
  const eye: Vec3 = [14.5, -3.95, 0.9]
  await page.evaluate((p) => window.__hew_test!.setCamera({ position: p, target: [6.5, -3.95, 0.9] }), eye)
  for (const y of [-4.35, -3.95, -3.55]) await expect.poll(() => hits(page, eye, [6.5, y, 0.9])).toBe(true)
  for (const y of [-4.6, -3.3]) expect(await hits(page, eye, [6.5, y, 0.9])).toBe(false)
})

test('open for editing the figure stands in its saved pose', async ({ page }) => {
  const { instance, component } = await setup(page)
  await page.evaluate((c) => window.__hew_test!.setComponentFacesCamera(c, true), component)
  const eye: Vec3 = [8, 0, 0.9]
  await look(page, eye)
  await expect.poll(() => hits(page, eye, [0, 0.6, 0.9])).toBe(true)
  const at = await page.evaluate(() => window.__hew_test!.worldToScreen([0, 0.3, 0.9]))
  const canvas = (await page.locator('canvas').first().boundingBox())!
  await page.mouse.dblclick(canvas.x + at.x, canvas.y + at.y)
  await expect.poll(() => page.evaluate(() => window.__hew_test!.getExplodeSessionInstance())).toBe(instance)
  await expect.poll(() => hits(page, eye, [0, 0.6, 0.9])).toBe(false)
  expect(await hits(page, eye, [0, 0.05, 0.9])).toBe(true)
})
