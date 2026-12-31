import { test, expect, type Page } from '@playwright/test'
import { inferenceChip } from './helpers/inferenceChip'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** The chip at the cursor names what a click right now takes, tool by tool,
 *  and the click then takes exactly that. A gesture, and a tool that places
 *  points, keep the snap's words. */

type Vec3 = [number, number, number]

// Seen from above: a solid, a group of two, a component, and a drawn square.
const SOLID: Vec3 = [1, 1, 1]
const SOLID_CORNER: Vec3 = [2, 2, 1]
const GROUP: Vec3 = [4, 1, 1]
const COMPONENT: Vec3 = [7.5, 1, 1]
const DRAWN_FACE: Vec3 = [1, 5, 0]
const DRAWN_LINE: Vec3 = [1, 4, 0]
const DRAWN_CORNER: Vec3 = [0, 4, 0]
const NOTHING: Vec3 = [5, 5.3, 0]

async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.setCamera({ position: [4, 3, 15], target: [4, 3.001, 0], up: [0, 1, 0], fovDeg: 45 })
    h.drawBox([0, 0, 0], [2, 2, 0], 1)
    const a = h.drawBox([3, 0, 0], [4.5, 2, 0], 1)
    const b = h.drawBox([5, 0, 0], [6, 2, 0], 1)
    h.groupNodes([{ kind: 'object', id: a }, { kind: 'object', id: b }])
    h.makeComponent([h.drawBox([7, 0, 0], [8, 2, 0], 1)])
    h.drawLineChain([[0, 4, 0], [2, 4, 0], [2, 6, 0], [0, 6, 0], [0, 4, 0]])
  })
}

async function at(page: Page, w: Vec3): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate((w) => window.__hew_test!.worldToScreen(w), w)
  return { x: box.x + p.x, y: box.y + p.y }
}

/** The chip's word with the pointer resting on `w`. */
async function word(page: Page, w: Vec3): Promise<string> {
  const p = await at(page, w)
  await page.mouse.move(p.x - 40, p.y - 40)
  await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(80)
  return inferenceChip(page)
}

async function pick(page: Page, tool: string): Promise<void> {
  await page.evaluate(() => window.__hew_test!.selectNodes([]))
  await page.getByRole('radio', { name: tool, exact: true }).click()
}

const kinds = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.__hew_test!.getSelection().map((s) => s.kind).sort())

test('Select: the word is what the click selects', async ({ page }) => {
  await boot(page)
  await pick(page, 'Select')
  for (const [where, expected, kind] of [
    [SOLID, 'Object', 'object'],
    [SOLID_CORNER, 'Object', 'object'],
    [GROUP, 'Group', 'group'],
    [COMPONENT, 'Component', 'instance'],
    [DRAWN_FACE, 'Face', 'draft-island'],
    [DRAWN_LINE, 'Line', 'draft-edge'],
    // The snap says "Endpoint" here; the click takes a line.
    [DRAWN_CORNER, 'Line', 'draft-edge'],
  ] as const) {
    expect(await word(page, [...where])).toBe(expected)
    const p = await at(page, [...where])
    await page.mouse.click(p.x, p.y)
    expect(await kinds(page)).toEqual([kind])
    await page.waitForTimeout(500)
  }
  expect(await word(page, NOTHING)).toBe('')
})

test('Move and Edit Vertex: a corner is named where they pick one up', async ({ page }) => {
  await boot(page)
  await pick(page, 'Move')
  expect(await word(page, DRAWN_CORNER)).toBe('Corner')
  expect(await word(page, DRAWN_LINE)).toBe('Line')
  expect(await word(page, GROUP)).toBe('Group')
  expect(await word(page, SOLID)).toBe('Object')
  expect(await word(page, NOTHING)).toBe('')
  // Under way, the snap's own name is what counts.
  await word(page, SOLID)
  const p = await at(page, SOLID)
  await page.mouse.click(p.x, p.y)
  expect(await word(page, DRAWN_CORNER)).toContain('Endpoint')
  await page.keyboard.press('Escape')

  await page.getByTestId('menu-bar').getByText('Tools', { exact: true }).click()
  await page.getByText('Edit Vertex').last().click()
  expect(await word(page, DRAWN_CORNER)).toBe('Corner')
  expect(await word(page, DRAWN_FACE)).toBe('')
})

test('Rotate, Scale, Flip and Eraser name the thing they take', async ({ page }) => {
  await boot(page)
  for (const tool of ['Rotate', 'Scale', 'Flip', 'Eraser']) {
    await pick(page, tool)
    expect(await word(page, COMPONENT), tool).toBe('Component')
    expect(await word(page, GROUP), tool).toBe('Group')
    expect(await word(page, SOLID), tool).toBe('Object')
    expect(await word(page, NOTHING), tool).toBe('')
  }
  expect(await word(page, DRAWN_LINE)).toBe('Line')
})

test('Push/Pull and Offset name a face, and say why under it when it is refused', async ({ page }) => {
  await boot(page)
  for (const tool of ['Push/Pull', 'Offset']) {
    await pick(page, tool)
    expect(await word(page, SOLID), tool).toBe('Face')
    expect(await word(page, DRAWN_FACE), tool).toBe('Face')
    expect(await word(page, NOTHING), tool).toBe('')
    expect(await word(page, COMPONENT), tool).toBe('Face')
    await expect(page.getByTestId('inference-tip-hint')).toBeVisible()
  }
})

test('Line keeps the snap words: the click places a point', async ({ page }) => {
  await boot(page)
  await pick(page, 'Line')
  expect(await word(page, DRAWN_CORNER)).toContain('Endpoint')
  expect(await word(page, SOLID)).toContain('On Face')
})
