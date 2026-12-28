import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'
import { answerFileInput } from './helpers/filePicker'
import { menu } from './helpers/failedOpen'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** File ▸ Import… brings a file into the open model: its size is shown and
 *  its unit can be corrected, then it hangs on the pointer until a click sets
 *  it down, as one thing and one undo step. */

const HERE = dirname(fileURLToPath(import.meta.url))
const SKP = join(HERE, '../../crates/skp-import/tests/fixtures')
const file = (path: string): number[] => [...readFileSync(path)]

const sizeDialog = (page: Page) => page.getByRole('dialog', { name: /^(import size|stl import units)$/i })
const ghostUp = (page: Page) => expect(page.getByText(/^Inserting/)).toBeVisible()

/** A page holding one box, 2 m wide, with the picker answering `bytes`. */
async function modelAndFile(page: Page, name: string, bytes: number[]): Promise<void> {
  await page.addInitScript(
    ([n, b]) => {
      const buf = new Uint8Array(b as number[])
      // @ts-expect-error test override of the File System Access API
      window.showOpenFilePicker = async () => [{ getFile: async () => ({ name: n, arrayBuffer: async () => buf.slice().buffer }) }]
    },
    [name, bytes] as [string, number[]],
  )
  answerFileInput(page, name, bytes)
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const h = window.__hew_test!
    h.drawBox([0, 0, 0], [2, 2, 0], 1)
    h.setCamera({ position: [4, -12, 13], target: [3, 1, 0], up: [0, 0, 1], fovDeg: 45 })
  })
}

/** A `.hew` built in the page, then thrown away with it. */
async function built(page: Page, build: () => number[]): Promise<number[]> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  return page.evaluate(build)
}

const state = (page: Page) =>
  page.evaluate(() => {
    const h = window.__hew_test!
    return { hash: h.getModelStateHash(), depth: h.getUndoDepth(), objects: h.getObjectIds() }
  })

/** Click the ground at `x`, `y`, off every snap. */
async function setDown(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!
  const p = await page.evaluate(([x, y]) => window.__hew_test!.worldToScreen([x, y, 0]), [x, y])
  await page.mouse.move(box.x + p.x - 12, box.y + p.y - 8)
  await page.mouse.move(box.x + p.x, box.y + p.y, { steps: 4 })
  await page.mouse.click(box.x + p.x, box.y + p.y)
  await expect(page.getByText(/^Inserting/)).toHaveCount(0)
}

async function boundsOf(page: Page, before: string[]): Promise<number[][]> {
  return page.evaluate((before) => {
    const h = window.__hew_test!
    return h.getObjectIds().filter((id) => !before.includes(id)).map((id) => h.getObjectBounds(id))
  }, before)
}

test('a SketchUp file joins the open model where it is clicked, in one undo step', async ({ page }) => {
  await modelAndFile(page, 'box.skp', file(join(SKP, 'box.skp')))
  const before = await state(page)
  await menu(page, 'File', 'Import…')
  const dialog = sizeDialog(page)
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await expect(dialog.getByRole('radio', { name: /as in the file/i })).toBeChecked()
  // Nothing has changed yet, and nothing asked to discard the model.
  expect((await state(page)).hash).toBe(before.hash)
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await ghostUp(page)
  await setDown(page, 5, 1)

  const after = await state(page)
  expect(after.objects.length).toBe(before.objects.length + 1)
  expect(after.objects).toContain(before.objects[0])
  expect(after.depth).toBe(before.depth + 1)
  const [b] = await boundsOf(page, before.objects)
  expect(b[0]).toBeGreaterThan(4)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await state(page)).hash).toBe(before.hash)
})

for (const [label, scale] of [['Millimeters', 0.001], ['Centimeters', 0.01], ['Inches', 0.0254], ['Meters', 1]] as const) {
  test(`an STL read in ${label.toLowerCase()} comes in at that size`, async ({ page }) => {
    await modelAndFile(page, 'cube.stl', file(join(HERE, 'fixtures/stl/cube_binary.stl')))
    const before = await state(page)
    await menu(page, 'File', 'Import…')
    const dialog = sizeDialog(page)
    await dialog.getByRole('radio', { name: new RegExp(`^${label}`) }).check()
    await dialog.getByRole('button', { name: 'Import', exact: true }).click()
    await ghostUp(page)
    await setDown(page, 6, 0)
    const [b] = await boundsOf(page, before.objects)
    expect(b[3] - b[0]).toBeCloseTo(STL_CUBE * scale, 5)
    expect(b[5] - b[2]).toBeCloseTo(STL_CUBE * scale, 5)
  })
}
/** The cube's edge in the file's own numbers. */
const STL_CUBE = 10

test('a COLLADA file names its unit, and another one rescales it', async ({ page }) => {
  await modelAndFile(page, 'box.dae', file(join(SKP, 'box.dae')))
  const before = await state(page)
  await menu(page, 'File', 'Import…')
  const dialog = sizeDialog(page)
  await expect(dialog.getByRole('radio', { name: /as in the file \(inches\)/i })).toBeChecked({ timeout: 20_000 })
  const own = await dialog.getByText(/as in the file/i).textContent()
  const width = Number(/([\d.]+) (mm|m)/.exec(own!.replace(',', ''))![1]) * (/ mm/.test(own!) ? 0.001 : 1)
  await dialog.getByRole('radio', { name: /centimeters/i }).check()
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await ghostUp(page)
  await setDown(page, 6, 0)
  const [b] = await boundsOf(page, before.objects)
  expect((b[3] - b[0]) * 2.54).toBeCloseTo(width, 2)
})

test('parts and loose lines of a Hefty file arrive as one group', async ({ page }) => {
  const bytes = await built(page, () => {
    const h = window.__hew_test!
    h.drawBox([0, 0, 0], [1, 1, 0], 1)
    h.drawBox([2, 0, 0], [3, 1, 0], 1)
    h.drawLineChain([[-6, 0.5, 0], [-1, 0.5, 0]])
    return h.save()
  })
  await modelAndFile(page, 'Two parts.hew', bytes)
  const before = await state(page)
  await menu(page, 'File', 'Import…')
  await sizeDialog(page).getByRole('button', { name: 'Import', exact: true }).click()
  await ghostUp(page)
  await setDown(page, 5, 1)
  const picked = await page.evaluate(() => {
    const h = window.__hew_test!
    return h.getSelection().map((n) => ({ kind: n.kind, name: h.getNodeName(n.kind, n.id), members: h.getGroupMembers(n.id).length }))
  })
  expect(picked).toEqual([{ kind: 'group', name: 'Two parts', members: 2 }])
  expect((await state(page)).depth).toBe(before.depth + 1)
})

test('the same file twice shares its component', async ({ page }) => {
  const bytes = await built(page, () => {
    const h = window.__hew_test!
    h.makeComponent([h.drawBox([0, 0, 0], [1, 1, 0], 1)])
    return h.save()
  })
  await modelAndFile(page, 'leg.hew', bytes)
  for (const x of [5, 7]) {
    await menu(page, 'File', 'Import…')
    await sizeDialog(page).getByRole('button', { name: 'Import', exact: true }).click()
    await ghostUp(page)
    await setDown(page, x, 1)
  }
  const [defs, copies] = await page.evaluate(() => {
    const h = window.__hew_test!
    const ids = h.getComponentIds()
    return [ids.length, h.getInstancesOf(ids[0]).length]
  })
  expect([defs, copies]).toEqual([1, 2])
})

test('scenes stay in the file, and the app says so', async ({ page }) => {
  await modelAndFile(page, 'two-scenes.skp', file(join(SKP, 'two-scenes.skp')))
  await menu(page, 'File', 'Import…')
  await sizeDialog(page).getByRole('button', { name: 'Import', exact: true }).click({ timeout: 20_000 })
  await ghostUp(page)
  await setDown(page, 6, 0)
  await expect(page.getByText(/Not imported: 2 scenes/)).toBeVisible()
})

test('Cancel in the dialog and Escape on the pointer leave the model as it was', async ({ page }) => {
  await modelAndFile(page, 'box.skp', file(join(SKP, 'box.skp')))
  const before = await state(page)
  await menu(page, 'File', 'Import…')
  await sizeDialog(page).getByRole('button', { name: 'Cancel' }).click({ timeout: 20_000 })
  await expect(sizeDialog(page)).toHaveCount(0)
  await menu(page, 'File', 'Import…')
  await sizeDialog(page).getByRole('button', { name: 'Import', exact: true }).click({ timeout: 20_000 })
  await ghostUp(page)
  await page.keyboard.press('Escape')
  await expect(page.getByText(/^Inserting/)).toHaveCount(0)
  expect(await state(page)).toEqual(before)
})
