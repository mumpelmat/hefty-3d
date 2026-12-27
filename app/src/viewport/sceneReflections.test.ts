import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { flatFaces } from './flatFaces'
import { FrameBudget, mirrorCamera, shareOfView } from './sceneReflections'
import { ReflectiveMaterial } from './reflectiveMaterial'
import { noMirrors } from './mirrorLook'

describe('flatFaces', () => {
  it('finds the six sides of a box, the largest first', () => {
    const g = new THREE.BoxGeometry(4, 2, 1)
    const faces = flatFaces(g, 0, Infinity)
    expect(faces.map((f) => Math.round(f.area))).toEqual([8, 8, 4, 4, 2, 2])
    expect(faces[0].plane.normal.z ** 2).toBeCloseTo(1, 6)
    expect(faces[0].corners).toHaveLength(8)
  })

  it('takes the caps of a cylinder and leaves its smooth wall', () => {
    const faces = flatFaces(new THREE.CylinderGeometry(1, 1, 2, 48), 0, Infinity)
    expect(faces).toHaveLength(2)
    for (const f of faces) expect(Math.abs(f.plane.normal.y)).toBeCloseTo(1, 6)
  })

  it('reads only the stretch it is given', () => {
    const g = new THREE.BoxGeometry(1, 1, 1)
    expect(flatFaces(g, 0, 6)).toHaveLength(1)
  })
})

describe('mirrorCamera', () => {
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 2) // y = 2, facing -y
  const persp = (): THREE.PerspectiveCamera => {
    const c = new THREE.PerspectiveCamera(45, 1.5, 0.1, 100)
    c.up.set(0, 0, 1)
    c.position.set(1, -4, 1.5)
    c.lookAt(0.5, 2, 1)
    c.updateMatrixWorld()
    return c
  }
  const ortho = (): THREE.OrthographicCamera => {
    const c = new THREE.OrthographicCamera(-3, 3, 2, -2, 0.1, 100)
    c.up.set(0, 0, 1)
    c.position.set(1, -4, 3)
    c.lookAt(0, 2, 0)
    c.updateMatrixWorld()
    return c
  }

  it.each([['perspective', persp], ['parallel', ortho]] as const)('%s: a thing shows in the mirror where the light ray hits it', (_name, make) => {
    const camera = make()
    const toPicture = new THREE.Matrix4()
    const view = mirrorCamera(camera, plane, toPicture)
    const thing = new THREE.Vector3(1.4, 0.3, 0.9)
    const image = thing.clone().addScaledVector(plane.normal, -2 * plane.distanceToPoint(thing))
    // Where the eye sees the thing in the mirror: on the way to its image.
    const back = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2)
    const eye = make().position
    const from = camera instanceof THREE.OrthographicCamera ? image.clone().addScaledVector(back, 50) : eye
    const hit = new THREE.Ray(from, image.clone().sub(from).normalize()).intersectPlane(plane, new THREE.Vector3())!
    const p = new THREE.Vector4(hit.x, hit.y, hit.z, 1).applyMatrix4(toPicture)
    const drawn = thing.clone().applyMatrix4(view.matrixWorldInverse).applyMatrix4(view.projectionMatrix)
    expect(p.x / p.w).toBeCloseTo(drawn.x / 2 + 0.5, 5)
    expect(p.y / p.w).toBeCloseTo(drawn.y / 2 + 0.5, 5)
  })

  it('cuts off what lies behind the mirror', () => {
    const view = mirrorCamera(persp(), plane, new THREE.Matrix4())
    const depth = (y: number): number => new THREE.Vector3(0.6, y, 1).applyMatrix4(view.matrixWorldInverse).applyMatrix4(view.projectionMatrix).z
    expect(depth(1.9)).toBeGreaterThan(-1)
    expect(depth(2.1)).toBeLessThan(-1)
  })
})

describe('shareOfView', () => {
  it('is the part of the view a box takes', () => {
    const identity = new THREE.Matrix4()
    const box = (x0: number, x1: number): THREE.Vector3[] => [new THREE.Vector3(x0, -1, 0), new THREE.Vector3(x1, 1, 0)]
    expect(shareOfView(box(-1, 1), identity)).toBe(1)
    expect(shareOfView(box(0, 1), identity)).toBe(0.5)
    expect(shareOfView(box(2, 3), identity)).toBe(0)
  })
})

describe('FrameBudget', () => {
  it('spends less after slow frames and more again after a long smooth stretch', () => {
    const b = new FrameBudget()
    for (let i = 0; i < 3; i++) b.frame(50)
    expect(b.step).toBe(1)
    for (let i = 0; i < 30; i++) b.frame(50)
    expect(b.step).toBe(FrameBudget.MAX_STEP)
    for (let i = 0; i < 59; i++) b.frame(12)
    expect(b.step).toBe(FrameBudget.MAX_STEP)
    b.frame(12)
    expect(b.step).toBe(FrameBudget.MAX_STEP - 1)
    // The pause before a movement is no slow frame.
    for (let i = 0; i < 10; i++) b.frame(5000)
    expect(b.step).toBe(FrameBudget.MAX_STEP - 1)
  })
})

describe('ReflectiveMaterial', () => {
  it('hands its mirrors to a clone and to the shader', () => {
    const look = noMirrors()
    const m = new ReflectiveMaterial({ metalness: 1, roughness: 0 })
    m.mirrors = look
    expect(m.clone().mirrors).toBe(look)
    const lib = THREE.ShaderLib.standard
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms)
    expect(shader.uniforms.hewMirrorCount).toBe(look.hewMirrorCount)
    expect(shader.fragmentShader).toContain('radiance = mix( radiance, hewSeen.rgb, hewSeen.a )')
  })
})
