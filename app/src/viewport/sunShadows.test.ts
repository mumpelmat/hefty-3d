import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { SunLight } from '../shadows/shadowSettings'
import { MODEL_LIGHT_RIG, MODEL_SUN_POSITION } from './sceneLook'
import { boxCorners, chooseRect, groundReach, lightBasis, sharedPoints, SunShadows, type ShadowedScene } from './sunShadows'

const box = (a: [number, number, number], b: [number, number, number]) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b))
const boundsOf = (points: THREE.Vector3[]) => new THREE.Box3().setFromPoints(points)

describe('the fit of the shadow map', () => {
  it('looks along the light with axes at right angles, at the zenith too', () => {
    for (const d of [[0.3, -0.5, 0.8], [0, 0, 1], [0, 1, 0], [1, 0, 0.001]] as [number, number, number][]) {
      const b = lightBasis(d)
      expect(b.right.dot(b.dir)).toBeCloseTo(0, 10)
      expect(b.up.dot(b.dir)).toBeCloseTo(0, 10)
      expect(b.up.dot(b.right)).toBeCloseTo(0, 10)
      expect(b.up.length()).toBeCloseTo(1, 10)
    }
  })

  it('finds what two bodies share', () => {
    const shared = (a: THREE.Box3, b: THREE.Box3) => boundsOf(sharedPoints(boxCorners(a), boxCorners(b)))
    const a = box([0, 0, 0], [4, 4, 4])
    expect(shared(a, box([1, 1, 1], [2, 2, 2]))).toEqual(box([1, 1, 1], [2, 2, 2]))
    expect(shared(box([1, 1, 1], [2, 2, 2]), a)).toEqual(box([1, 1, 1], [2, 2, 2]))
    expect(shared(a, box([3, -1, -1], [9, 1, 9]))).toEqual(box([3, 0, 0], [4, 1, 4]))
    expect(sharedPoints(boxCorners(a), boxCorners(box([5, 5, 5], [6, 6, 6])))).toHaveLength(0)
  })

  it('reaches the ground behind the model, and not without end at sunset', () => {
    const post = box([0, 0, 0], [1, 1, 2])
    const s = Math.SQRT1_2
    // Sun in the east at 45 degrees: the shadow lies 2 m to the west.
    expect(groundReach(post, new THREE.Vector3(s, 0, s)).min.x).toBeCloseTo(-2, 6)
    expect(groundReach(post, new THREE.Vector3(1, 0, 1e-9)).min.x).toBeCloseTo(-120, 3)
  })

  it('keeps a fit that will do, and gives a moving view the whole model', () => {
    const whole = { x0: 0, x1: 100, y0: 0, y1: 100 }
    const room = { x0: 50, x1: 54, y0: 50, y1: 54 }
    const snug = chooseRect(null, room, whole, false)
    expect(snug.x1 - snug.x0).toBeLessThan(6)
    expect(chooseRect(snug, { ...room, x0: 50.2 }, whole, false)).toBe(snug)
    // Out of the fitted part: everything, at once.
    const next = { x0: 60, x1: 64, y0: 50, y1: 54 }
    expect(chooseRect(snug, next, whole, true)).toBe(whole)
    expect(chooseRect(whole, next, whole, true)).toBe(whole)
    expect(chooseRect(whole, next, whole, false)).not.toBe(whole)
  })
})

describe('SunShadows', () => {
  const NOON: SunLight = { toSun: [0, -0.6, 0.8], onFaces: true, onGround: true, soft: true, light: 0.8, dark: 0.45 }
  function setup(content: THREE.Box3 | null = box([0, 0, 0], [1, 1, 1])) {
    const scene = new THREE.Scene()
    const ambient = new THREE.AmbientLight()
    const sun = new THREE.DirectionalLight()
    const end = vi.fn()
    const source = {
      contentRevision: 0, getRenderMode: vi.fn(() => 'shaded'), beginShadowPass: vi.fn(() => end), setShadowTone: vi.fn(),
      forEachVisibleWorldBox: vi.fn((cb: (b: THREE.Box3) => void) => { if (content !== null) cb(content) }),
    } satisfies ShadowedScene
    const renderer = {
      capabilities: { maxTextureSize: 16384 }, shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false },
      getRenderTarget: () => null, setRenderTarget: vi.fn(), render: vi.fn(),
    }
    const facing = vi.fn((_d: THREE.Vector3, _c: THREE.Camera, draw: () => void) => draw())
    const shadows = new SunShadows(renderer as unknown as THREE.WebGLRenderer, scene, source, ambient, sun, facing, () => {})
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    camera.up.set(0, 0, 1)
    camera.position.set(4, -4, 3)
    camera.lookAt(0, 0, 0)
    return { shadows, source, sun, ambient, camera, renderer, end }
  }

  it('off, is the light the app always had and draws nothing', () => {
    const s = setup()
    s.shadows.setTheme('light')
    s.shadows.update(s.camera)
    expect([s.ambient.intensity, s.sun.intensity]).toEqual([MODEL_LIGHT_RIG.light.ambient, MODEL_LIGHT_RIG.light.directional])
    expect(s.sun.position.toArray()).toEqual(MODEL_SUN_POSITION)
    expect(s.renderer.render).not.toHaveBeenCalled()
    expect(s.shadows.ground.visible).toBe(false)
  })

  it('draws the map once, and again for a change of the model or the sun only', () => {
    const s = setup()
    s.shadows.setLight(NOON)
    s.shadows.update(s.camera, false, 0)
    s.camera.position.x += 0.1
    s.shadows.update(s.camera, false, 1000)
    expect(s.shadows.info.passes).toBe(1)
    s.source.contentRevision++
    s.shadows.update(s.camera, false, 2000)
    expect(s.shadows.info.passes).toBe(2)
    s.shadows.setLight({ ...NOON, toSun: [0.6, 0, 0.8] }, true)
    s.shadows.update(s.camera, false, 3000)
    expect(s.shadows.info).toMatchObject({ passes: 3, size: 1024 })
    // The slider rests: the same sun, in full.
    s.shadows.setLight({ ...NOON, toSun: [0.6, 0, 0.8] }, false)
    s.shadows.update(s.camera, false, 4000)
    expect(s.shadows.info).toMatchObject({ passes: 4, size: 4096 })
    expect(s.end).toHaveBeenCalledTimes(4)
    expect(s.sun.castShadow).toBe(true)
  })

  it('has no shadows at night, in wireframe or without a model', () => {
    const night = setup()
    night.shadows.setLight({ ...NOON, toSun: null })
    night.shadows.update(night.camera)
    expect(night.sun.intensity).toBe(0)
    expect(night.ambient.intensity).toBeCloseTo(0.45 * Math.PI, 10)
    const wire = setup()
    wire.source.getRenderMode.mockReturnValue('wireframe')
    wire.shadows.setLight(NOON)
    wire.shadows.update(wire.camera)
    const empty = setup(null)
    empty.shadows.setLight(NOON)
    empty.shadows.update(empty.camera)
    for (const s of [night, wire, empty]) {
      expect(s.shadows.info.passes).toBe(0)
      expect(s.sun.castShadow).toBe(false)
      expect(s.shadows.ground.visible).toBe(false)
    }
  })

  it('the map covers the model and the ground its shadow lies on', () => {
    const s = setup()
    s.shadows.setLight(NOON)
    s.shadows.update(s.camera)
    const c = s.sun.shadow.camera
    c.position.copy(s.sun.position)
    c.lookAt(s.sun.target.position)
    c.updateMatrixWorld()
    const corners = [...boxCorners(box([0, 0, 0], [1, 1, 1])), new THREE.Vector3(0, 1.75, 0), new THREE.Vector3(1, 1.75, 0)]
    for (const p of corners) {
      const q = p.clone().project(c)
      for (const v of q.toArray()) expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('a page has its own light and gives the live one back', () => {
    const s = setup()
    s.shadows.setTheme('dark')
    s.shadows.setLight(NOON)
    const live = [s.ambient.intensity, s.sun.intensity]
    const undo = s.shadows.forPage(null)
    expect(s.ambient.intensity).toBe(MODEL_LIGHT_RIG.light.ambient)
    undo()
    expect([s.ambient.intensity, s.sun.intensity]).toEqual(live)
    s.shadows.forPage(undefined)
    expect(s.sun.intensity).toBeCloseTo(0.8 * Math.PI, 10)
    // A page that blends in linear light needs more black for the same gray.
    const { opacity } = s.shadows.ground.material as THREE.ShadowMaterial
    s.shadows.forPage(undefined, true)
    expect((1 - (s.shadows.ground.material as THREE.ShadowMaterial).opacity) ** (1 / 2.2)).toBeCloseTo(1 - opacity, 10)
  })

  it('a dark ground shows the sunlight around the model', () => {
    const s = setup()
    s.shadows.setLight(NOON)
    s.shadows.update(s.camera, true)
    const width = s.shadows.ground.scale.x
    s.shadows.setDarkGround(true)
    s.shadows.update(s.camera, true)
    expect(s.shadows.ground.scale.x).toBeGreaterThan(1.5 * width)
  })
})
