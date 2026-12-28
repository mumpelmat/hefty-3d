import * as THREE from 'three'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { faceNormalMaterial } from './faceNormalMaterial'

/**
 * View ▸ Ambient Occlusion: soft contact shading in corners and creases,
 * drawn over the Shaded view (three's ground-truth AO, `GTAOPass`).
 *
 * Only solid faces cast it. The pass's depth and normals come from a
 * faces-only render through a camera restricted to one layer, the way the
 * print pass finds silhouettes (`printPass.ts`), so edges, the grid,
 * guides, gizmos and tool previews cast none. The scene itself is drawn to
 * the canvas exactly as without AO (same colours, same antialiasing); the
 * denoised occlusion is then multiplied onto it. Where no face is, the
 * occlusion is 1 and the canvas keeps its colour.
 */

/** The layer the faces-only pass sees. The print pass uses 30, and the two
 * never run inside each other, but a layer of its own keeps that so. */
export const AO_FACES_LAYER = 29

/** Radius of the occlusion search as a share of the camera's distance to
 * what it orbits: a corner reads the same whether the model is a screw or
 * a house, and zooming in does not wash it out. */
export const AO_RADIUS_PER_DISTANCE = 0.04

/** How dark full occlusion gets (GTAO's blend intensity). */
const AO_INTENSITY = 0.85

/** What the pass needs of the renderer of the scene. */
export interface AoFaces {
  /** Put every face mesh on `layer`, or take it off. */
  setFacesLayer(layer: number, on: boolean): void
  /** The section cut's clip planes, so the cut faces cast nothing. */
  getSectionClipPlanes(): THREE.Plane[]
}

type AoCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera

/** The AO radius for a camera this far from its target. */
export function aoRadiusFor(distance: number): number {
  return Math.max(1e-6, distance * AO_RADIUS_PER_DISTANCE)
}

export class AmbientOcclusion {
  private readonly renderer: THREE.WebGLRenderer
  private gbufferRt: THREE.WebGLRenderTarget | null = null
  private readonly normalMat = faceNormalMaterial()
  /** One pass per camera: GTAO fixes perspective or parallel when it is built. */
  private readonly passes = new Map<AoCamera, GTAOPass>()
  /** Draws a pass's blend (canvas × occlusion) over the whole canvas. */
  private readonly quad = new FullScreenQuad()
  private readonly layerMask = new THREE.Layers()
  private width = 0
  private height = 0

  /** Whether `renderer` can draw the passes: a WebGL renderer with its
   *  render-stats object. A stand-in renderer (the unit tests' jsdom one)
   *  draws the plain render instead. */
  static supported(renderer: THREE.WebGLRenderer): boolean {
    const info = (renderer as { info?: { reset?: unknown } }).info
    return typeof info?.reset === 'function' && typeof renderer.getDrawingBufferSize === 'function'
  }

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer
    this.layerMask.set(AO_FACES_LAYER)
  }

  /** Draws `scene` through `camera` to the canvas, with AO. `distance`:
   * the camera's distance to what it orbits. */
  render(scene: THREE.Scene, camera: AoCamera, faces: AoFaces, distance: number): void {
    const renderer = this.renderer
    const size = renderer.getDrawingBufferSize(new THREE.Vector2())
    this.ensureSize(size.x, size.y)
    const gbuffer = this.gbufferRt!
    // The render-stats readout reads `renderer.info` after the frame: the
    // passes count together, not just the last one.
    const autoReset = renderer.info.autoReset
    renderer.info.reset()
    renderer.info.autoReset = false
    const savedAutoClear = renderer.autoClear
    try {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)

      this.renderFaces(scene, camera, faces, gbuffer)

      const pass = this.passFor(scene, camera, gbuffer)
      // Thickness, the depth past which a sample no longer occludes, goes
      // with the radius: a part standing in front of a wall it does not
      // touch casts no halo onto it.
      const radius = aoRadiusFor(distance)
      pass.updateGtaoMaterial({ radius, thickness: radius })
      // `Off`: occlusion and denoise into the pass's own targets only.
      pass.render(renderer, gbuffer, gbuffer, 0, false)
      const blend = pass.blendMaterial
      blend.uniforms.intensity.value = AO_INTENSITY
      blend.uniforms.tDiffuse.value = pass.pdRenderTarget.texture
      renderer.setRenderTarget(null)
      renderer.autoClear = false
      this.quad.material = blend
      this.quad.render(renderer)
    } finally {
      renderer.autoClear = savedAutoClear
      renderer.setRenderTarget(null)
      renderer.info.autoReset = autoReset
    }
  }

  dispose(): void {
    this.gbufferRt?.dispose()
    this.gbufferRt = null
    for (const p of this.passes.values()) p.dispose()
    this.passes.clear()
    this.quad.dispose()
    this.normalMat.dispose()
  }

  private ensureSize(w: number, h: number): void {
    if (this.gbufferRt !== null && w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.gbufferRt?.dispose()
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    this.gbufferRt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, depthTexture, stencilBuffer: false, samples: 0 })
    // A pass holds the old G-buffer's textures: rebuild them at the new size.
    for (const p of this.passes.values()) p.dispose()
    this.passes.clear()
  }

  /** The faces alone, as view-space normals plus depth. */
  private renderFaces(scene: THREE.Scene, camera: AoCamera, faces: AoFaces, target: THREE.WebGLRenderTarget): void {
    const renderer = this.renderer
    this.normalMat.clippingPlanes = faces.getSectionClipPlanes()
    const savedLayers = camera.layers.mask
    const savedOverride = scene.overrideMaterial
    const savedBackground = scene.background
    const savedClear = renderer.getClearColor(new THREE.Color())
    const savedAlpha = renderer.getClearAlpha()
    faces.setFacesLayer(AO_FACES_LAYER, true)
    camera.layers.mask = this.layerMask.mask
    scene.overrideMaterial = this.normalMat
    scene.background = null
    try {
      renderer.setClearColor(0x7777ff, 1)
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
    } finally {
      scene.overrideMaterial = savedOverride
      scene.background = savedBackground
      camera.layers.mask = savedLayers
      faces.setFacesLayer(AO_FACES_LAYER, false)
      renderer.setClearColor(savedClear, savedAlpha)
    }
  }

  private passFor(scene: THREE.Scene, camera: AoCamera, gbuffer: THREE.WebGLRenderTarget): GTAOPass {
    let pass = this.passes.get(camera)
    if (pass === undefined) {
      pass = new GTAOPass(scene, camera, this.width, this.height, {
        depthTexture: gbuffer.depthTexture ?? undefined,
        normalTexture: gbuffer.texture,
      })
      pass.output = GTAOPass.OUTPUT.Off
      // A wider denoise than the default: the shading is soft, its grain
      // should not show.
      pass.updatePdMaterial({ radius: 12, samples: 16, rings: 2 })
      pass.updateGtaoMaterial({ samples: 24 })
      this.passes.set(camera, pass)
    }
    return pass
  }
}
