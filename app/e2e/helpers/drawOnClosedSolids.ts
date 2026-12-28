import { test } from '@playwright/test'

/** Turns on Settings ▸ Editing ▸ Draw directly on closed solids for every
 *  test of the file: they are about what a shape does to the face it joins,
 *  not about opening the solid first (`draw-closed-solid.spec.ts`). */
export function drawOnClosedSolids(): void {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('hew.settings.drawOnClosedSolids', 'true'))
  })
}
