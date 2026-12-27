import { expect, it } from 'vitest'
import { swatchSheen } from './swatchSheen'

it('shows metal in bands, a polish as a streak, and nothing for a matt material', () => {
  expect(swatchSheen(0, 1)).toBeNull()
  expect(swatchSheen(0, 0.6)).toBeNull()
  expect(swatchSheen(1, 0.05)).toContain('rgba(0, 0, 0')
  expect(swatchSheen(0, 0.05)).not.toContain('rgba(0, 0, 0')
  // The glossier, the stronger.
  const first = (s: string | null) => Number(/255, 255, 255, (0\.[1-9]\d*)/.exec(s!)![1])
  expect(first(swatchSheen(1, 0.1))).toBeGreaterThan(first(swatchSheen(1, 0.6)))
})
