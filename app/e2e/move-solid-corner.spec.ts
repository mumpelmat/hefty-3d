import { test, expect, type Page } from '@playwright/test'
import {
  buildViewProjection,
  worldToPagePixel,
  type CameraParams,
  type Mat4,
} from './helpers/projectWorldToScreen'

/**
 * Move inside an object open for editing, with REAL pointer input: a
 * double-click opens the object (and leaves it selected), and Move on one
 * of its corners lifts that corner, folding the faces around it, instead of
 * moving the whole object. The same holds for an object opened inside a
 * group and inside a component. Outside the object, Move takes the whole
 * object from the same corner.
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

// The 3/4 framing of a 2×1×1 m box at the origin group-session.spec.ts uses.
const CAMERA: CameraParams = {
  position: { x: 5, y: -5, z: 5 },
  target: { x: 1.2, y: 0.5, z: 0.5 },
  up: { x: 0, y: 0, z: 1 },
  fovDeg: 50,
  near: 0.1,
  far: 1000,
}

function px(ctx: Ctx, x: number, y: number, z: number): { x: number; y: number } {
  const p = worldToPagePixel({ x, y, z }, ctx.vp, ctx.rect)
  if (p === null) throw new Error(`world (${x},${y},${z}) does not project onto the canvas`)
  return p
}

async function ready(page: Page): Promise<Ctx> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 15_000 })
  await page.evaluate(
    (c) =>
      window.__hew_test!.setCamera({
        position: [c.position.x, c.position.y, c.position.z],
        target: [c.target.x, c.target.y, c.target.z],
        up: [c.up.x, c.up.y, c.up.z],
        fovDeg: c.fovDeg,
      }),
    CAMERA,
  )
  const box = await page.locator('canvas').first().boundingBox()
  if (box === null) throw new Error('viewport canvas has no bounding box')
  const rect = { left: box.x, top: box.y, width: box.width, height: box.height }
  return { vp: buildViewProjection(CAMERA, rect.width / rect.height), rect }
}

async function dblClickWorld(page: Page, ctx: Ctx, x: number, y: number, z: number): Promise<void> {
  const p = px(ctx, x, y, z)
  await page.mouse.move(p.x, p.y)
  await page.mouse.click(p.x, p.y, { clickCount: 2 })
  await page.waitForTimeout(250)
}

/** Move: pick up the box's top corner (2,1,1) and set it down 0.5 m higher. */
async function moveCornerUp(page: Page, ctx: Ctx): Promise<void> {
  await page.keyboard.press('m')
  await page.waitForTimeout(100)
  const c = px(ctx, 2, 1, 1)
  await page.mouse.move(c.x - 4, c.y - 4)
  await page.waitForTimeout(40)
  await page.mouse.move(c.x, c.y)
  await page.waitForTimeout(200)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(150)
  const t = px(ctx, 2, 1, 1.5)
  await page.mouse.move(t.x, t.y, { steps: 8 })
  await page.waitForTimeout(150)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(200)
}

/** The object's bounds. A pointer stands on whole pixels in some browsers, and
 *  one is about a centimeter here: what it sets down is off by up to half. */
async function expectBounds(page: Page, id: string, want: number[]): Promise<void> {
  const got = await page.evaluate((i) => window.__hew_test!.getObjectBounds(i), id)
  want.forEach((v, i) => expect(got[i], `bounds ${got.join(', ')}`).toBeCloseTo(v, 2))
}

test('an object opened by double-click: Move lifts its corner, the base stays', async ({ page }) => {
  const ctx = await ready(page)
  const box = await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [2, 1, 0], 1))
  await dblClickWorld(page, ctx, 1, 0.5, 1)
  expect(await page.evaluate(() => window.__hew_test!.getSelection())).toEqual([{ kind: 'object', id: box }])
  await moveCornerUp(page, ctx)
  await expectBounds(page, box, [0, 0, 0, 2, 1, 1.5])
})

test('an object opened inside a group: Move lifts its corner', async ({ page }) => {
  const ctx = await ready(page)
  const box = await page.evaluate(() => {
    const h = window.__hew_test!
    const b = h.drawBox([0, 0, 0], [2, 1, 0], 1)
    h.groupNodes([{ kind: 'object', id: b }])
    return b
  })
  await dblClickWorld(page, ctx, 1, 0.5, 1)
  await dblClickWorld(page, ctx, 1, 0.5, 1)
  await moveCornerUp(page, ctx)
  await expectBounds(page, box, [0, 0, 0, 2, 1, 1.5])
})

test('an object opened inside a component: Move lifts its corner', async ({ page }) => {
  const ctx = await ready(page)
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.makeComponent([h.drawBox([0, 0, 0], [2, 1, 0], 1)])
  })
  await dblClickWorld(page, ctx, 1, 0.5, 1)
  await dblClickWorld(page, ctx, 1, 0.5, 1)
  const ids = await page.evaluate(() => window.__hew_test!.getObjectIds())
  expect(ids).toHaveLength(1)
  await moveCornerUp(page, ctx)
  await expectBounds(page, ids[0], [0, 0, 0, 2, 1, 1.5])
})

test('outside the object, Move takes the whole object from the corner', async ({ page }) => {
  const ctx = await ready(page)
  const box = await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [2, 1, 0], 1))
  await moveCornerUp(page, ctx)
  await expectBounds(page, box, [0, 0, 0.5, 2, 1, 1.5])
})

test('inside a turned box the tools work along the box: its end face moves along its length', async ({ page }) => {
  const ctx = await ready(page)
  const box = await page.evaluate(() => {
    const h = window.__hew_test!
    const b = h.drawBox([0, 0, 0], [2, 1, 0], 1)
    h.rotateObject(b, 30)
    return b
  })
  const c = Math.cos(Math.PI / 6)
  const s = Math.sin(Math.PI / 6)
  // The box's centre, after turning 30° about the origin.
  const mid: [number, number, number] = [1 * c - 0.5 * s, 1 * s + 0.5 * c, 1]
  await dblClickWorld(page, ctx, mid[0], mid[1], mid[2])
  const axes = await page.evaluate(() => window.__hew_test!.getActiveAxes())
  // Red runs along the box's length (or against it), blue stays up.
  expect(Math.abs(axes[3] * c + axes[4] * s)).toBeCloseTo(1, 6)
  expect(axes[11]).toBeCloseTo(1, 6)

  // Move the end face 0.5 m along red with the arrow lock and a typed length.
  const end: [number, number, number] = [2 * c - 0.5 * s, 2 * s + 0.5 * c, 0.5]
  await page.keyboard.press('m')
  await page.waitForTimeout(100)
  const p = px(ctx, ...end)
  await page.mouse.move(p.x - 4, p.y - 4)
  await page.waitForTimeout(40)
  await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(200)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(150)
  await page.keyboard.press('ArrowRight')
  const q = px(ctx, end[0] + 0.4 * c, end[1] + 0.4 * s, end[2])
  await page.mouse.move(q.x, q.y, { steps: 8 })
  await page.waitForTimeout(150)
  await page.keyboard.type('0.5')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(250)

  // Measured along its own axes the box is now 2.5 × 1 × 1: still square.
  const frame = await page.evaluate((id) => window.__hew_test!.getPartFrame(id), box)
  expect(frame.extents.map((e) => Math.round(e * 1e6) / 1e6)).toEqual([2.5, 1, 1])

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => window.__hew_test!.getActiveAxes())).toEqual(
    await page.evaluate(() => window.__hew_test!.getDrawingAxes()),
  )
})
