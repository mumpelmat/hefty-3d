import { describe, expect, it } from 'vitest'
import { AO_RADIUS_PER_DISTANCE, aoRadiusFor } from './ambientOcclusion'

describe('aoRadiusFor', () => {
  it('follows the camera distance, so a corner reads the same at any model scale', () => {
    expect(aoRadiusFor(10)).toBeCloseTo(10 * AO_RADIUS_PER_DISTANCE)
    expect(aoRadiusFor(1000) / aoRadiusFor(10)).toBeCloseTo(100)
  })

  it('stays positive at the target', () => {
    expect(aoRadiusFor(0)).toBeGreaterThan(0)
  })
})
