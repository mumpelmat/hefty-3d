import { test, expect, type Page } from '@playwright/test'

/** File ▸ New reads New with Welcome Screen while Ctrl (Option on a Mac) is
 *  held, and then brings back the welcome screen that is off on startup. */

async function boot(page: Page): Promise<string> {
  await page.goto('/')
  await page.waitForFunction(() => window.__hew_test?.isReady() === true, null, { timeout: 20_000 })
  return page.evaluate(() => (/Mac/.test(navigator.platform) ? 'Alt' : 'Control'))
}

const menu = (page: Page) => page.getByTestId('menu-bar')
const start = (page: Page) => page.getByText('Start modeling', { exact: true })

test('the held key swaps New, and a click or Enter shows the welcome screen', async ({ page }) => {
  const key = await boot(page)
  await expect(start(page)).toHaveCount(0)
  for (const run of ['click', 'enter'] as const) {
    await menu(page).getByText('File', { exact: true }).click()
    await expect(menu(page).getByText('New', { exact: true })).toBeVisible()
    await page.keyboard.down(key)
    const row = menu(page).getByText('New with Welcome Screen', { exact: true })
    await expect(row).toBeVisible()
    await page.keyboard.up(key)
    await expect(menu(page).getByText('New', { exact: true })).toBeVisible()
    await page.keyboard.down(key)
    if (run === 'click') await row.click()
    else await page.keyboard.press('Enter')
    await page.keyboard.up(key)
    await expect(start(page)).toBeVisible()
    await start(page).click()
    await expect(start(page)).toHaveCount(0)
  }
})

test('the command search finds it', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Search tools, actions, help' }).click()
  await page.keyboard.type('start screen')
  await page.getByRole('option', { name: /New with Welcome Screen/ }).click()
  await expect(start(page)).toBeVisible()
})
