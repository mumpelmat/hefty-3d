import type { Locator, Page } from '@playwright/test'

/** A material's tile in the Materials section, by its name. */
export const materialTile = (page: Page, name: string): Locator =>
  page.locator('[data-material-tile]').and(page.getByRole('button', { name, exact: true }))

/** The Default tile, which is always there. */
export const defaultTile = (page: Page): Locator => page.getByRole('button', { name: 'Default (unpainted)', exact: true })

/** Opens the Materials section when it is closed. */
export async function revealMaterials(page: Page): Promise<void> {
  if (!(await defaultTile(page).isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Materials', exact: true }).click()
  }
  await defaultTile(page).waitFor()
}

/** Makes a color through the "+" and gives it a name and a color. */
export async function newColor(page: Page, name: string, hex: string): Promise<void> {
  await page.getByRole('button', { name: 'New material' }).click()
  await page.getByRole('menuitem', { name: 'New color' }).click()
  const field = page.getByRole('textbox', { name: 'Name of the material' })
  await field.fill(name)
  await field.press('Enter')
  await materialTile(page, name).waitFor()
  await page.getByLabel(`Color for ${name}`).fill(hex)
}
