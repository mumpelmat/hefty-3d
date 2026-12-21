import { describe, expect, it } from 'vitest'
import { AO_RADIUS_PER_DISTANCE, AmbientOcclusion, aoRadiusFor } from './ambientOcclusion'

describe('aoRadiusFor', () => {
  it('follows the camera distance, so a corner reads the same at any model scale', () => {
    expect(aoRadiusFor(10)).toBeCloseTo(10 * AO_RADIUS_PER_DISTANCE)
    expect(aoRadiusFor(1000) / aoRadiusFor(10)).toBeCloseTo(100)
  })

  it('stays positive at the target', () => {
    expect(aoRadiusFor(0)).toBeGreaterThan(0)
  })
})

describe('AmbientOcclusion.supported', () => {
  it('turns down a stand-in renderer without render stats, so the plain render draws', () => {
    expect(AmbientOcclusion.supported({} as never)).toBe(false)
    expect(AmbientOcclusion.supported({ info: {} } as never)).toBe(false)
    expect(
      AmbientOcclusion.supported({ info: { reset: () => {} }, getDrawingBufferSize: () => null } as never),
    ).toBe(true)
  })
})
