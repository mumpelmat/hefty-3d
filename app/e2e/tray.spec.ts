import { test, expect, type Page } from './helpers/test'

declare global {
  interface Window {
    __hew_test?: import('../src/test/harness').HewTestHarness
  }
}

// Has failed once in many runs with nothing to show why, and the retry that
// Playwright traces by default passes. Keep the trace of the attempt that failed.
test.use({ trace: 'retain-on-failure' })

async function ready(page: Page) {
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, {
    timeout: 15_000,
  })
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await ready(page)
})

test('tray: hides to nothing, survives a reload, and comes back at its width', async ({ page }) => {
  const canvas = page.locator('canvas').first()
  const handle = page.getByRole('separator', { name: 'Resize panels' })
  const tray = page.getByRole('complementary', { name: 'Tray' })
  const objectInfo = page.getByRole('button', { name: 'Object Info', exact: true })

  // Give the tray a non-default width so "restored" means something.
  const h = (await handle.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2 - 80, h.y + h.height / 2, { steps: 5 })
  await page.mouse.up()
  const trayWidth = (await tray.boundingBox())!.width
  expect(trayWidth).toBeGreaterThan(330)
  // The canvas resizes on the viewport's ResizeObserver, a frame or more
  // behind the tray: wait until it ends at the handle before measuring it,
  // or a loaded machine records a mid-drag width.
  const handleLeft = (await handle.boundingBox())!.x
  await expect
    .poll(async () => {
      const c = (await canvas.boundingBox())!
      return Math.abs(c.x + c.width - handleLeft)
    })
    .toBeLessThanOrEqual(1)
  const openCanvas = (await canvas.boundingBox())!

  await page.getByRole('button', { name: 'Hide tray' }).click()
  await expect(tray).toBeHidden()
  await expect(handle).toBeHidden()
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(openCanvas.width + trayWidth / 2)

  await page.reload()
  await ready(page)
  await expect(objectInfo).toBeHidden()

  await page.getByRole('button', { name: 'Show tray' }).click()
  await expect(objectInfo).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show tray' })).toBeHidden()
  await expect.poll(async () => (await tray.boundingBox())!.width).toBeCloseTo(trayWidth, 0)
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeCloseTo(openCanvas.width, 0)
})

test('tray: a section shortcut brings a hidden tray back with that section open', async ({ page }) => {
  const objectInfo = page.getByRole('button', { name: 'Object Info', exact: true })
  await page.getByRole('button', { name: 'Hide tray' }).click()
  await expect(objectInfo).toBeHidden()

  await page.keyboard.press('ControlOrMeta+Shift+O')
  await expect(objectInfo).toBeVisible()
  await expect(objectInfo).toHaveAttribute('aria-expanded', 'true')

  // Tray shown again: the same shortcut goes back to flipping the section.
  await page.keyboard.press('ControlOrMeta+Shift+O')
  await expect(objectInfo).toHaveAttribute('aria-expanded', 'false')
})

test('tray: View > Scenes > Add Scene brings a hidden tray back with the rename focused', async ({ page }) => {
  await page.getByRole('button', { name: 'Hide tray' }).click()
  await expect(page.getByRole('complementary', { name: 'Tray' })).toBeHidden()

  await page.getByTestId('menu-bar').getByRole('button', { name: 'View' }).click()
  await page.getByText('Scenes', { exact: true }).last().hover()
  await page.getByText('Add Scene', { exact: true }).last().click()

  const nameInput = page.getByRole('textbox', { name: 'Scene name' })
  await expect(nameInput).toBeFocused()
  await expect(nameInput).toHaveValue('Scene 1')
  await page.keyboard.press('Escape')
  await expect(nameInput).toBeHidden()
})

// The View menu all but fills a window of these heights, so the Scenes submenu
// hangs below it. The menu measured that as its own overflow and looped until
// the app fell to the error screen. A range, because where it happens depends
// on the engine's fonts.
test('tray: a submenu hanging below a menu that fits survives the menu measuring again', async ({ page }) => {
  test.slow()
  for (let height = 620; height <= 780; height += 20) {
    await page.setViewportSize({ width: 1280, height })
    await page.goto('/')
    await ready(page)
    const hide = page.getByRole('button', { name: 'Hide tray' })
    if (await hide.isVisible()) await hide.click()
    await page.getByTestId('menu-bar').getByRole('button', { name: 'View' }).click()
    await page.getByText('Scenes', { exact: true }).last().hover()
    const addScene = page.getByText('Add Scene', { exact: true }).last()
    await expect(addScene).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    await expect(page.getByText(/Maximum update depth/), `${height}px tall`).toHaveCount(0)
    await expect(addScene).toBeVisible()
  }
})

test('tray: View > Tray toggles it and the menu check mark follows', async ({ page }) => {
  const tray = page.getByRole('complementary', { name: 'Tray' })
  const trayItem = async () => {
    await page.getByTestId('menu-bar').getByRole('button', { name: 'View' }).click()
    // The label shares its span with the check mark, so match either state.
    return page.getByTestId('menu-bar').getByText(/^✓?Tray$/)
  }

  const item = await trayItem()
  await expect(item).toContainText('✓')
  await item.click()
  await expect(tray).toBeHidden()

  const again = await trayItem()
  await expect(again).not.toContainText('✓')
  await again.click()
  await expect(tray).toBeVisible()
})

test('dock: View > Contextual Dock turns it off, and it stays off across a reload', async ({ page }) => {
  const dock = page.locator('[data-dock-context]')
  // The dock is there for a selection, so each check has one.
  const select = () => page.evaluate(() => {
    const h = window.__hew_test!
    h.selectNodes([{ kind: 'object', id: h.drawBox([0, 0, 0], [1, 1, 0], 1) }])
  })
  await select()
  await expect(dock).toBeVisible()
  const dockItem = async () => {
    await page.getByTestId('menu-bar').getByRole('button', { name: 'View' }).click()
    return page.getByTestId('menu-bar').getByText(/^✓?Contextual Dock$/)
  }

  await (await dockItem()).click()
  await expect(dock).toHaveCount(0)
  await page.reload()
  await ready(page)
  await select()
  await expect(page.getByText('1 object')).toBeVisible()
  await expect(dock).toHaveCount(0)
  await expect(await dockItem()).not.toContainText('✓')

  await page.getByTestId('menu-bar').getByText(/^✓?Contextual Dock$/).click()
  await expect(dock).toBeVisible()
})

test('tray: keyboard focus follows the hide and show controls', async ({ page }) => {
  const hide = page.getByRole('button', { name: 'Hide tray' })
  await hide.focus()
  await page.keyboard.press('Enter')
  const show = page.getByRole('button', { name: 'Show tray' })
  await expect(show).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('complementary', { name: 'Tray' })).toBeVisible()
  await expect(hide).toBeFocused()
})

test('dock: with it off, Object > Save Selection to Library… still saves a selection', async ({ page }) => {
  await page.getByTestId('menu-bar').getByRole('button', { name: 'View' }).click()
  await page.getByTestId('menu-bar').getByText(/^✓?Contextual Dock$/).click()
  await expect(page.locator('[data-dock-context]')).toHaveCount(0)

  await page.evaluate(() => {
    const h = window.__hew_test!
    const box = h.drawBox([0, 0, 0], [1, 1, 0], 1)
    h.selectNodes([{ kind: 'object', id: box }])
  })
  await page.getByRole('button', { name: 'Object', exact: true }).click()
  await page.getByTestId('menu-bar').getByText('Save Selection to Library…').click()
  await expect(page.getByRole('dialog', { name: 'Save to Library' })).toBeVisible()
})

test('tray: section heights drag independently and overflowing sections remain reachable', async ({ page }) => {
  const tray = page.getByRole('complementary', { name: 'Tray' })
  const outliner = page.getByRole('button', { name: 'Outliner', exact: true })
  if (await outliner.getAttribute('aria-expanded') === 'false') await outliner.click()
  const handle = page.getByRole('separator', { name: 'Outliner', exact: true })
  const section = handle.locator('..')
  const before = (await section.boundingBox())!.height
  await handle.scrollIntoViewIfNeeded()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 100, { steps: 5 })
  await page.mouse.up()
  const chosen = (await section.boundingBox())!.height
  expect(chosen).toBeCloseTo(before + 100, 0)
  await outliner.click()
  await outliner.click()
  expect((await section.boundingBox())!.height).toBeCloseTo(chosen, 0)

  // Grow beyond the entire tray with the accessible keyboard interaction.
  await handle.focus()
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown')
  await expect.poll(async () => tray.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  const changes = page.getByRole('button', { name: 'Changes', exact: true })
  await changes.scrollIntoViewIfNeeded()
  const last = (await changes.boundingBox())!
  const bounds = (await tray.boundingBox())!
  expect(last.y).toBeGreaterThanOrEqual(bounds.y)
  expect(last.y + last.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1)
  expect(await tray.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)

  // Another section gets its own size without taking the Outliner's choice.
  const info = page.getByRole('button', { name: 'Object Info', exact: true })
  if (await info.getAttribute('aria-expanded') === 'false') await info.click()
  const infoHandle = page.getByRole('separator', { name: 'Object Info', exact: true })
  await infoHandle.focus()
  await page.keyboard.press('ArrowDown')
  expect((await section.boundingBox())!.height).toBeCloseTo(chosen + 800, 0)
})

/** Scrollbars that take room (Windows, a Mac with a mouse) narrow a section's
 *  content. Where that alone rewraps a row, the section must settle: it once
 *  grew and shrank with every frame, for as long as the tray had that width. */
test('tray: a section settles where its scrollbar alone rewraps the content', async ({ playwright, browserName, launchOptions, baseURL }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be told to show its scrollbars')
  // Playwright hides scrollbars, and with them what this is about. Half
  // pixels count only on a real 2x display, not on an emulated one.
  const browser = await playwright.chromium.launch({
    ...launchOptions,
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: [...(launchOptions.args ?? []), '--force-device-scale-factor=2', '--window-size=1400,1400'],
  })
  const page = await browser.newPage({ baseURL, locale: 'en-US', viewport: null, deviceScaleFactor: undefined })
  await page.goto('/')
  await ready(page)
  const header = page.getByRole('complementary', { name: 'Tray' }).getByRole('button', { name: 'Materials', exact: true })
  if ((await header.getAttribute('aria-expanded')) === 'false') await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  const result = await page.locator('[data-tray-section-body="Materials"]').evaluate(async (body) => {
    const frames = async (n: number) => {
      for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
    }
    // Two blocks that share a line only while no scrollbar takes its room.
    const content = body.firstElementChild!
    const row = document.createElement('div')
    row.style.cssText = 'display: flex; flex-wrap: wrap; flex-shrink: 0'
    for (const width of [100, content.clientWidth - 105]) {
      const block = document.createElement('div')
      block.style.cssText = `width: ${width}px; height: 25px; flex-shrink: 0`
      row.append(block)
    }
    content.append(row)
    await frames(10)
    // One more material in the list, heights off the whole pixel included.
    const added = document.createElement('div')
    added.style.cssText = 'flex-shrink: 0'
    content.append(added)
    const unsettled: string[] = []
    const header = body.parentElement!.firstElementChild as HTMLElement
    for (const part of [0, 0.5]) {
      header.style.paddingBottom = `${part}px`
      for (const height of [42, 42.25, 42.5, 42.75]) {
        added.style.height = '0px'
        await frames(4)
        added.style.height = `${height}px`
        await frames(4)
        const seen = new Set<string>()
        for (let i = 0; i < 4; i++) {
          await frames(1)
          seen.add(`${body.clientWidth} x ${body.clientHeight}`)
        }
        // `scrollHeight` rounds away the half pixel that brings the scrollbar.
        const short = content.getBoundingClientRect().height + 9 - body.getBoundingClientRect().height
        if (seen.size > 1 || short > 0.01) unsettled.push(`${part} + ${height}: ${[...seen].join(', ')}, ${short} px short`)
      }
    }
    ;(body as HTMLElement).style.overflowY = 'scroll'
    return { unsettled, scrollbar: (body as HTMLElement).offsetWidth - body.clientWidth }
  })
  await browser.close()
  expect(result.scrollbar).toBeGreaterThan(0)
  expect(result.unsettled).toEqual([])
})
