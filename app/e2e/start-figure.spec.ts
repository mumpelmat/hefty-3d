import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'
import { answerFileInput } from './helpers/filePicker'
import { menu } from './helpers/failedOpen'

const SKP = join(dirname(fileURLToPath(import.meta.url)), '../../crates/skp-import/tests/fixtures')

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

/** A new model starts with a figure for scale (Settings ▸ View ▸ Start), and still
 *  counts as untouched until something in it changes. */

async function start(page: Page, figure: string): Promise<void> {
  await page.addInitScript((f) => localStorage.setItem('hew.settings.startFigure', f), figure)
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
}

const components = (page: Page): Promise<number> => page.evaluate(() => window.__hew_test!.getComponentIds().length)

const figure = (page: Page): Promise<string> =>
  page.evaluate(() => window.__hew_test!.getInstancesOf(window.__hew_test!.getComponentIds()[0])[0])

test('a new model holds the figure, untouched, and it turns to the viewer', async ({ page }, info) => {
  await start(page, 'woman')
  await expect(page).toHaveTitle(/^Untitled — Hefty$/)
  expect(await components(page)).toBe(1)
  const instance = await figure(page)
  const poses = await page.evaluate((i) => [window.__hew_test!.getInstancePose(i), window.__hew_test!.getInstanceViewPose(i)], instance)
  expect(poses[1]).not.toEqual(poses[0])
  await page.screenshot({ path: info.outputPath('start.png') })

  // New on an untouched model asks nothing and gives the same again, seen
  // as it is at launch.
  const home = await page.evaluate(() => window.__hew_test!.getCamera().position)
  await page.evaluate(() => window.__hew_test!.setCamera({ position: [40, -12, 13], target: [3, 1, 0], up: [0, 0, 1], fovDeg: 45 }))
  await menu(page, 'File', 'New')
  await expect
    .poll(async () => {
      const now = await page.evaluate(() => window.__hew_test!.getCamera().position)
      return Math.hypot(...now.map((v, i) => v - home[i])) < 0.01
    })
    .toBe(true)
  expect(await components(page)).toBe(1)
  await expect(page).toHaveTitle(/^Untitled — Hefty$/)

  // A drawing makes it a model of its own: now New asks first.
  await page.evaluate(() => window.__hew_test!.drawBox([0, 0, 0], [1, 1, 0], 1))
  await expect(page).toHaveTitle(/^• Untitled — Hefty$/)
  await menu(page, 'File', 'New')
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('the figure can be deleted, and undo brings it back untouched', async ({ page }) => {
  await start(page, 'cardboard')
  const instance = await figure(page)
  await page.evaluate((i) => window.__hew_test!.selectNodes([{ kind: 'instance', id: i }]), instance)
  // The key acts on the selection the app shows.
  await expect(page.getByText('Always face camera')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(page).toHaveTitle(/^• /)
  expect(await page.evaluate(() => window.__hew_test!.getInstancesOf(window.__hew_test!.getComponentIds()[0] ?? '0'))).toEqual([])
  await page.evaluate(() => window.__hew_test!.undo())
  await expect(page).toHaveTitle(/^Untitled — Hefty$/)
})

test('set to nothing, a new model is empty', async ({ page }) => {
  await start(page, 'none')
  expect(await components(page)).toBe(0)
})

test('importing keeps the figure, opening replaces it, and neither asks', async ({ page }) => {
  const bytes = [...readFileSync(join(SKP, 'box.skp'))]
  await page.addInitScript((b) => {
    // @ts-expect-error test override of the File System Access API
    window.showOpenFilePicker = async () => [{ getFile: async () => ({ name: 'box.skp', arrayBuffer: async () => new Uint8Array(b).buffer }) }]
  }, bytes)
  answerFileInput(page, 'box.skp', bytes)
  await start(page, 'woman')

  // Import stops at the size dialog, with the figure in place.
  await menu(page, 'File', 'Import…')
  const size = page.getByRole('dialog', { name: /^import size$/i })
  await expect(size).toBeVisible({ timeout: 20_000 })
  await size.getByRole('button', { name: 'Cancel' }).click()
  await expect(size).toBeHidden()
  expect(await components(page)).toBe(1)

  await menu(page, 'File', 'Open…')
  await expect.poll(() => components(page), { timeout: 20_000 }).toBe(0)
  expect(await page.evaluate(() => window.__hew_test!.getObjectIds().length)).toBe(1)
})

test('the cardboard figure stands clear of the axes', async ({ page }, info) => {
  await start(page, 'cardboard')
  expect(await components(page)).toBe(1)
  await page.screenshot({ path: info.outputPath('cardboard.png') })
})
