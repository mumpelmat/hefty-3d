import { test, expect, type Page } from './helpers/pointer'
import { buildViewProjection, worldToPagePixel, type CameraParams, type Mat4 } from './helpers/projectWorldToScreen'

/**
 * A component placed at an uneven scale opens for editing like any other,
 * with the components inside it, and every placement shows the edit at its
 * own scale. Real pointer and keyboard input.
 */

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

interface Ctx {
  vp: Mat4
  rect: { left: number; top: number; width: number; height: number }
}

const CAMERA: CameraParams = {
  position: { x: 9, y: -9, z: 9 },
  target: { x: 3, y: 1, z: 0.5 },
  up: { x: 0, y: 0, z: 1 },
  fovDeg: 45,
}

const NOTICE = 'This component is scaled unevenly.'

async function start(page: Page): Promise<Ctx> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
  await page.evaluate(
    (cam) =>
      window.__hew_test!.setCamera({
        position: [cam.position.x, cam.position.y, cam.position.z],
        target: [cam.target.x, cam.target.y, cam.target.z],
        up: [cam.up.x, cam.up.y, cam.up.z],
        fovDeg: cam.fovDeg,
      }),
    CAMERA,
  )
  const box = (await page.locator('canvas').first().boundingBox())!
  return {
    vp: buildViewProjection(CAMERA, box.width / box.height),
    rect: { left: box.x, top: box.y, width: box.width, height: box.height },
  }
}

async function click(page: Page, ctx: Ctx, at: [number, number, number], clickCount = 1): Promise<void> {
  const p = worldToPagePixel({ x: at[0], y: at[1], z: at[2] }, ctx.vp, ctx.rect)!
  await page.mouse.move(p.x - 4, p.y - 4)
  await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(80)
  await page.mouse.click(p.x, p.y, { clickCount })
  await page.waitForTimeout(200)
}

const scale = (page: Page, id: string, factors: [number, number, number], x: number) =>
  page.evaluate(
    ([id, factors, x]) => window.__hew_test!.apiDispatch({ method: 'hew.entity.scale', params: { ids: [id], anchor: [x, 0, 0], factors } }),
    [id, factors, x] as const,
  )

const frames = (page: Page) =>
  page.evaluate(() => {
    const reply = window.__hew_test!.apiDispatch({ method: 'hew.query.context', params: {} })
    const { stack, fallback } = reply.result as { stack: unknown[]; fallback: unknown[] }
    return [stack.length, fallback.length]
  })

/** The top-level instance whose bounds start at `x`: its API id, and how
 *  high it reaches. */
const instanceAt = (page: Page, x: number) =>
  page.evaluate((x) => {
    const call = (method: string, params: unknown) => window.__hew_test!.apiDispatch({ method, params })
    const list = (call('hew.query.occurrences', { kinds: ['instance'] }).result as { occurrences: { id: string; depth: number }[] }).occurrences
    for (const { id, depth } of list) {
      if (depth !== 0) continue
      const text = JSON.stringify(call('hew.query.entity', { id }).result)
      const corner = (name: string) => JSON.parse(new RegExp(`"${name}":(\\[[^\\]]+\\])`).exec(text)![1]) as number[]
      if (Math.abs(corner('min')[0] - x) < 1e-6) return { id, top: corner('max')[2] }
    }
    throw new Error(`no instance at x = ${x}`)
  }, x)
const topAt = async (page: Page, x: number) => (await instanceAt(page, x)).top

async function push(page: Page, ctx: Ctx, at: [number, number, number], distance: string): Promise<void> {
  await page.keyboard.press('p')
  await click(page, ctx, at)
  await page.keyboard.type(distance)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  await page.keyboard.press('Space')
}

test('an unevenly scaled copy opens, and its edit reaches the others at their scale', async ({ page }) => {
  const ctx = await start(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    const { component } = h.makeComponent([h.drawBox([0, 0, 0], [2, 2, 0], 1)])
    h.placeInstance(component, 5, 0, 0)
  })
  expect(await topAt(page, 5)).toBeCloseTo(1, 6)
  expect((await scale(page, (await instanceAt(page, 0)).id, [1, 1, 2], 0)).error).toBeUndefined()
  expect(await topAt(page, 0)).toBeCloseTo(2, 6)

  await click(page, ctx, [1, 1, 2], 2)
  expect(await frames(page)).toEqual([1, 0])
  await expect(page.getByText(NOTICE)).toBeVisible()
  await push(page, ctx, [1, 1, 2], '0.5m')
  expect(await page.evaluate(() => window.__hew_test!.getLastError())).toBeNull()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  expect(await frames(page)).toEqual([0, 0])

  expect(await topAt(page, 0)).toBeCloseTo(2.5, 6)
  // Half a metre where heights are doubled is a quarter in the component.
  expect(await topAt(page, 5)).toBeCloseTo(1.25, 6)

  // Undone with the close and the open, as one walk back.
  const steps = await page.evaluate(() => window.__hew_test!.getUndoDepth())
  expect(steps).toBeGreaterThan(0)
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__hew_test!.undo() })
  expect(await topAt(page, 5)).toBeCloseTo(1, 6)
})

test('a component inside an unevenly scaled one opens with a second double-click', async ({ page }) => {
  const ctx = await start(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    const inner = h.makeComponent([h.drawBox([0, 0, 0], [2, 2, 0], 1)])
    h.placeInstance(inner.component, 8, 0, 0)
    h.drawBox([3, 0, 0], [4, 2, 0], 1)
  })
  const inner = await instanceAt(page, 0)
  const made = await page.evaluate((inner) => {
    const h = window.__hew_test!
    const call = (method: string, params: unknown) => h.apiDispatch({ method, params })
    const boxes = (call('hew.query.occurrences', { kinds: ['object'] }).result as { occurrences: { id: string; depth: number }[] }).occurrences
    return call('hew.component.create', { members: [inner, boxes.find((o) => o.depth === 0)!.id] })
  }, inner.id)
  expect(made.error).toBeUndefined()
  expect((await scale(page, (await instanceAt(page, 0)).id, [1, 1, 2], 0)).error).toBeUndefined()

  await click(page, ctx, [1, 1, 2], 2)
  expect(await frames(page)).toEqual([1, 0])
  await click(page, ctx, [1, 1, 2], 2)
  expect(await frames(page)).toEqual([2, 0])
  await push(page, ctx, [1, 1, 2], '0.5m')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  expect(await frames(page)).toEqual([0, 0])
  expect(await topAt(page, 0)).toBeCloseTo(2.5, 6)
  expect(await topAt(page, 8)).toBeCloseTo(1.25, 6)
})
