/**
 * sceneReflections — the model in its own reflective materials. The studio
 * environment (`studioEnvironment.ts`) shows a room that is not there; this
 * shows what is.
 *
 * Flat faces are mirrors: the model is drawn once more for each, from behind
 * the plane, and the face shows that picture. The largest in view get one,
 * as many as the settings allow, and a mirror seen in a mirror gets one of
 * its own down to the set depth.
 *
 * Everything else, a cylinder or a sphere, reflects a probe: the view all
 * around from the middle of the object, laid over the studio. A probe does
 * not depend on the camera, so turning the view costs nothing; one is drawn
 * again when the model has changed and rests, one per frame.
 *
 * What it costs is a setting (`ReflectionSettings`), and with `auto` the
 * time frames take decides: while the view moves, mirrors get coarser and
 * fewer until it moves smoothly, and at rest they are drawn in full.
 */
import * as THREE from 'three'
import type { ReflectionEnvironment } from './studioEnvironment'
import { buildStudioScene } from './studioEnvironment'
import { flatFaces, type FlatFace } from './flatFaces'
import { MAX_MIRRORS, MIRROR_MAX_ROUGHNESS, type MirrorLook } from './mirrorLook'

export type ReflectionQuality = 'auto' | 'low' | 'medium' | 'high'

export interface ReflectionSettings {
  /** Reflect the model, not only the studio. */
  scene: boolean
  quality: ReflectionQuality
  /** Flat mirrors at once. */
  mirrors: number
  /** How often a mirror shows in a mirror: 1 is not at all. */
  depth: number
  /** How far a reflection sees, in meters; 0 is everything. */
  reach: number
}

/** The layer of what shows in a reflection: the model, not the handles,
 *  the grid or a preview. */
export const REFLECTED_LAYER = 27

interface Grade {
  /** Size of a mirror's picture against the view's. */
  scale: number
  taps: number
  probe: number
  probes: number
}

const GRADES: Record<'low' | 'medium' | 'high', Grade> = {
  low: { scale: 0.35, taps: 6, probe: 64, probes: 3 },
  medium: { scale: 0.65, taps: 12, probe: 128, probes: 6 },
  high: { scale: 1.25, taps: 20, probe: 256, probes: 12 },
}

/** One reflective material on one mesh, as the renderer hands it out. */
export interface ReflectiveFace {
  geometry: THREE.BufferGeometry
  /** The stretch of the index this material draws. */
  start: number
  count: number
  matrix: THREE.Matrix4
  material: THREE.MeshStandardMaterial
}

/** What the reflections need of the renderer of the scene. */
export interface ReflectedScene {
  /** Goes up whenever geometry, visibility or materials change. */
  readonly contentRevision: number
  reflectiveFaces(): ReflectiveFace[]
  setFacesLayer(layer: number, on: boolean): void
  setEdgesLayer(layer: number, on: boolean): void
  /** Fade faces and edges out toward `reach` meters in front of `plane`;
   *  null or 0 shows everything. */
  setReflectionLimit(plane: THREE.Plane | null, reach: number): void
  readonly mirrorLook: MirrorLook
}

type ViewCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera

interface Mirror {
  plane: THREE.Plane
  /** The faces that lie in it: the box around each, and how much a
   *  reflection shows on it. */
  panes: { corners: THREE.Vector3[]; weight: number }[]
}

/** How much a reflection shows on a material: all of it on a polished
 *  metal, a hint on a varnished floor. */
function mirrorWeight(m: THREE.MeshStandardMaterial): number {
  return (0.25 + 0.75 * m.metalness) * (1 - m.roughness / MIRROR_MAX_ROUGHNESS)
}

/** Whether two camera poses are one: orbit damping goes on shifting the last
 *  digits long after the view has come to rest. */
function samePose(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
  const size = Math.max(1, Math.abs(b.elements[12]), Math.abs(b.elements[13]), Math.abs(b.elements[14]))
  return a.elements.every((v, i) => Math.abs(v - b.elements[i]) <= (i >= 12 ? 1e-5 * size : 1e-5))
}

/** How big a box of points is in the view, 0..1, and 0 when none of it is
 *  in view. */
export function shareOfView(corners: readonly THREE.Vector3[], viewProjection: THREE.Matrix4): number {
  let [x0, y0, x1, y1] = [1, 1, -1, -1]
  const v = new THREE.Vector4()
  let behind = 0
  for (const c of corners) {
    v.set(c.x, c.y, c.z, 1).applyMatrix4(viewProjection)
    if (v.w <= 1e-6) {
      behind++
      continue
    }
    x0 = Math.min(x0, v.x / v.w)
    x1 = Math.max(x1, v.x / v.w)
    y0 = Math.min(y0, v.y / v.w)
    y1 = Math.max(y1, v.y / v.w)
  }
  if (behind === corners.length) return 0
  // Partly behind the eye: it may well fill the view.
  if (behind > 0) return 0.5
  const w = Math.min(1, x1) - Math.max(-1, x0)
  const h = Math.min(1, y1) - Math.max(-1, y0)
  return w <= 0 || h <= 0 ? 0 : (w * h) / 4
}

/** The camera that looks out of a mirror: `camera` reflected in `plane`, its
 *  near side cut off at the mirror. `toPicture` takes a world point on the
 *  mirror to its place in the picture. (three's `Reflector` does the same
 *  for one object.) */
export function mirrorCamera(camera: ViewCamera, plane: THREE.Plane, toPicture: THREE.Matrix4): ViewCamera {
  const n = plane.normal
  const out = camera.clone() as ViewCamera
  const flip = (p: THREE.Vector3): THREE.Vector3 => p.addScaledVector(n, -2 * plane.distanceToPoint(p))
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
  const e = camera.matrixWorld.elements
  const ahead = new THREE.Vector3(-e[8], -e[9], -e[10]).normalize().add(eye)
  const up = new THREE.Vector3(e[4], e[5], e[6]).normalize().reflect(n)
  out.position.copy(flip(eye.clone()))
  out.up.copy(up)
  out.lookAt(flip(ahead))
  out.updateMatrixWorld(true)
  out.projectionMatrix.copy(camera.projectionMatrix)
  // A reflection is mirrored left to right, and so is an off-center view.
  out.projectionMatrix.elements[8] *= -1
  out.projectionMatrix.elements[12] *= -1
  toPicture.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  toPicture.multiply(out.projectionMatrix).multiply(out.matrixWorldInverse)

  // The near plane becomes the mirror (Lengyel, "Oblique View Frustum Depth
  // Projection and Clipping"): nothing behind it gets into the picture.
  const near = plane.clone().applyMatrix4(out.matrixWorldInverse)
  const clip = new THREE.Vector4(near.normal.x, near.normal.y, near.normal.z, near.constant)
  const p = out.projectionMatrix.elements
  const q = new THREE.Vector4((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
  const parallel = (camera as THREE.OrthographicCamera).isOrthographicCamera === true
  if (parallel) q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -camera.far, 1)
  clip.multiplyScalar(2 / clip.dot(q))
  p[2] = clip.x
  p[6] = clip.y
  p[10] = parallel ? clip.z : clip.z + 1
  p[14] = parallel ? clip.w - 1 : clip.w
  out.projectionMatrixInverse.copy(out.projectionMatrix).invert()
  return out
}

/** Decides how much a moving view may spend. Fed the time between frames
 *  while the view moves; answers with a step from 0 (all) to `MAX_STEP`. */
export class FrameBudget {
  static readonly MAX_STEP = 4
  step = 0
  private slow = 0
  private quick = 0

  frame(ms: number): void {
    // A pause between two movements is no slow frame.
    if (ms > 400) return
    if (ms > 30) {
      this.quick = 0
      if (++this.slow >= 3) {
        this.slow = 0
        this.step = Math.min(FrameBudget.MAX_STEP, this.step + 1)
      }
    } else if (ms < 18) {
      this.slow = 0
      // Slower back up than down, so it does not swing.
      if (++this.quick >= 60) {
        this.quick = 0
        this.step = Math.max(0, this.step - 1)
      }
    }
  }
}

interface Probe {
  at: THREE.Vector3
  target: THREE.WebGLRenderTarget | null
  dirty: boolean
}

/** The least a mirror must take of the view, 0..1. */
const MIN_SHARE = 0.0003
/** Mirrors drawn within a mirror. */
const INNER_MIRRORS = 2
/** Milliseconds the model must rest before probes are drawn again. */
const PROBE_REST_MS = 250
/** Milliseconds after the last camera move at which the view is at rest. */
const VIEW_REST_MS = 140

export class SceneReflections {
  private settings: ReflectionSettings = { scene: false, quality: 'auto', mirrors: 3, depth: 1, reach: 0 }
  /** One texture per depth, the mirrors' pictures side by side in it. */
  private levels: THREE.WebGLRenderTarget[] = []
  private readonly budget = new FrameBudget()
  private lastFrame = 0
  private lastMove = -Infinity
  private readonly lastView = new THREE.Matrix4()
  private revision = -1
  private changedAt = 0
  private faces: ReflectiveFace[] = []
  private mirrors: Mirror[] = []
  private readonly flat = new WeakMap<THREE.BufferGeometry, Map<string, FlatFace[]>>()
  private probes: Probe[] = []
  private pmrem: THREE.PMREMGenerator | null = null
  private cube: THREE.CubeCamera | null = null
  private cubeTarget: THREE.WebGLCubeRenderTarget | null = null
  private studio: THREE.Scene | null = null
  private readonly layer = new THREE.Layers()
  private pending: ReturnType<typeof setTimeout> | null = null
  private coarse = false
  /** What the last frame drew, for the debug readout and tests. */
  readonly info = { mirrors: 0, passes: 0, probes: 0, step: 0 }

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly source: ReflectedScene,
    private readonly environment: ReflectionEnvironment,
    private readonly lights: readonly THREE.Object3D[],
    /** Extra things a reflection shows (a style's sky and ground), fitted to
     *  the camera they are drawn from. */
    private readonly backdrop: { group: THREE.Object3D; shown: () => boolean; aim: (camera: ViewCamera, w: number, h: number) => void },
    private readonly redraw: () => void,
  ) {
    this.layer.set(REFLECTED_LAYER)
  }

  setSettings(settings: ReflectionSettings): void {
    const probesChange = settings.scene !== this.settings.scene || settings.quality !== this.settings.quality || settings.reach !== this.settings.reach
    this.settings = settings
    this.budget.step = 0
    if (probesChange) this.revision = -1
    if (!settings.scene) this.release()
  }

  /** Something the model reflects changed that is no geometry: a style, the
   *  light, a hidden ground. */
  invalidate(): void {
    this.revision = -1
  }

  private grade(): Grade {
    const q = this.settings.quality
    return GRADES[q === 'auto' ? 'high' : q]
  }

  /** Brings mirrors and probes up to date for a frame seen through `camera`.
   *  `width` and `height` in pixels of the target, `lines` whether edges
   *  show. Before the frame is drawn. */
  update(camera: ViewCamera, width: number, height: number, lines: boolean, now = performance.now(), final = false): void {
    const look = this.source.mirrorLook
    look.hewMirrorCount.value = 0
    this.info.mirrors = this.info.passes = 0
    if (!this.settings.scene) return
    this.readContent(now)
    if (this.faces.length === 0) return

    camera.updateMatrixWorld()
    const moved = !samePose(this.lastView, camera.matrixWorld)
    if (moved) {
      if (this.settings.quality === 'auto') this.budget.frame(now - this.lastFrame)
      this.lastView.copy(camera.matrixWorld)
      this.lastMove = now
    }
    this.lastFrame = now
    const moving = !final && now - this.lastMove < VIEW_REST_MS
    this.coarse = moving && this.budget.step > 0
    this.info.step = this.coarse ? this.budget.step : 0

    this.drawProbe(camera, now, moving)
    this.drawMirrors(camera, width, height, lines)
    // What was drawn coarse, or put off, is made good once the view rests.
    if (this.coarse || this.probes.some((p) => p.dirty)) this.wake(moving ? VIEW_REST_MS + 20 : PROBE_REST_MS)
  }

  private wake(ms: number): void {
    if (this.pending !== null) clearTimeout(this.pending)
    this.pending = setTimeout(() => {
      this.pending = null
      this.redraw()
    }, ms)
  }

  // ------------------------------------------------------------- the content

  private readContent(now: number): void {
    if (this.source.contentRevision === this.revision) return
    this.revision = this.source.contentRevision
    this.changedAt = now
    this.faces = this.source.reflectiveFaces()
    this.mirrors = this.findMirrors()
    this.placeProbes()
  }

  private flatOf(f: ReflectiveFace): FlatFace[] {
    let of = this.flat.get(f.geometry)
    if (of === undefined) this.flat.set(f.geometry, (of = new Map()))
    const key = `${f.start}:${f.count}`
    let list = of.get(key)
    if (list === undefined) of.set(key, (list = flatFaces(f.geometry, f.start, f.count)))
    return list
  }

  private findMirrors(): Mirror[] {
    const out: Mirror[] = []
    const byPlane = new Map<string, Mirror>()
    for (const f of this.faces) {
      if (f.material.roughness >= MIRROR_MAX_ROUGHNESS) continue
      for (const flat of this.flatOf(f)) {
        const plane = flat.plane.clone().applyMatrix4(f.matrix)
        const corners = flat.corners.map((c) => c.clone().applyMatrix4(f.matrix))
        // Two panes in one plane are one mirror.
        const k = `${plane.normal.x.toFixed(3)},${plane.normal.y.toFixed(3)},${plane.normal.z.toFixed(3)},${plane.constant.toFixed(3)}`
        const pane = { corners, weight: mirrorWeight(f.material) }
        const same = byPlane.get(k)
        if (same !== undefined) {
          same.panes.push(pane)
          continue
        }
        const m = { plane, panes: [pane] }
        byPlane.set(k, m)
        out.push(m)
      }
    }
    return out
  }

  // ------------------------------------------------------------- the mirrors

  /** The mirrors that count most in the view of `camera`, at most `count`. */
  private seenBy(camera: ViewCamera, count: number, except: THREE.Plane | null): Mirror[] {
    const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
    const e = camera.matrixWorld.elements
    const ahead = new THREE.Vector3(-e[8], -e[9], -e[10])
    const parallel = (camera as THREE.OrthographicCamera).isOrthographicCamera === true
    return this.mirrors
      .filter((m) => m.plane !== except && (parallel ? m.plane.normal.dot(ahead) < -1e-4 : m.plane.distanceToPoint(eye) > 1e-5))
      .map((m) => ({ m, share: m.panes.reduce((sum, p) => sum + p.weight * shareOfView(p.corners, viewProjection), 0) }))
      .filter(({ share }) => share > MIN_SHARE)
      .sort((a, b) => b.share - a.share)
      .slice(0, count)
      .map(({ m }) => m)
  }

  private drawMirrors(camera: ViewCamera, width: number, height: number, lines: boolean): void {
    const grade = this.grade()
    const step = this.coarse ? this.budget.step : 0
    const count = Math.max(1, Math.min(MAX_MIRRORS, this.settings.mirrors) - (step > 1 ? step - 1 : 0))
    const depth = step > 0 ? 1 : Math.max(1, this.settings.depth)
    const scale = grade.scale * [1, 0.6, 0.45, 0.35, 0.25][step]
    const seen = this.seenBy(camera, count, null)
    if (seen.length === 0) return

    const r = this.renderer
    const saved = {
      target: r.getRenderTarget(),
      autoClear: r.autoClear,
      clear: r.getClearColor(new THREE.Color()),
      alpha: r.getClearAlpha(),
      background: this.scene.background,
      backdrop: this.backdrop.group.visible,
    }
    this.source.setFacesLayer(REFLECTED_LAYER, true)
    // Thin lines in a coarse picture would come out as thick steps.
    this.source.setEdgesLayer(REFLECTED_LAYER, lines && scale >= 0.6)
    for (const l of this.lights) l.layers.enable(REFLECTED_LAYER)
    const sky = this.backdrop.shown()
    this.backdrop.group.visible = sky
    this.backdrop.group.traverse((o) => { if (sky) o.layers.enable(REFLECTED_LAYER) })
    try {
      this.scene.background = null
      r.setClearColor(0x000000, 0)
      r.autoClear = false
      this.source.mirrorLook.hewMirrorTaps.value = step > 0 ? Math.min(6, grade.taps) : grade.taps
      this.source.mirrorLook.hewMirrorSoft.value = scale < 0.9 ? 0.7 / Math.max(64, height * scale) : 0
      this.drawLevel(camera, seen, Math.max(64, Math.round(width * scale)), Math.max(64, Math.round(height * scale)), depth, count)
      this.info.mirrors = seen.length
    } finally {
      this.source.setReflectionLimit(null, 0)
      this.source.setFacesLayer(REFLECTED_LAYER, false)
      this.source.setEdgesLayer(REFLECTED_LAYER, false)
      for (const l of this.lights) l.layers.disable(REFLECTED_LAYER)
      this.backdrop.group.traverse((o) => o.layers.disable(REFLECTED_LAYER))
      this.backdrop.group.visible = saved.backdrop
      this.scene.background = saved.background
      r.setClearColor(saved.clear, saved.alpha)
      r.autoClear = saved.autoClear
      r.setRenderTarget(saved.target)
    }
  }

  /** Draws the pictures of `mirrors` as `camera` sees them into the texture
   *  of `depth`, and leaves the reflective materials pointing at it. */
  private drawLevel(camera: ViewCamera, mirrors: Mirror[], w: number, h: number, depth: number, count: number): void {
    const r = this.renderer
    const look = this.source.mirrorLook
    // The tiles lie in a grid. It is as big as the settings may need, not as
    // the mirrors in view do: a texture made anew whenever one more comes
    // into view would stall the frame.
    const columns = count > 1 ? 2 : 1
    const rows = Math.ceil(count / columns)
    const target = this.level(depth, w * columns, h * rows)
    const made = mirrors.map((m, i) => {
      const toPicture = new THREE.Matrix4()
      const view = mirrorCamera(camera, m.plane, toPicture)
      const tile = new THREE.Vector4((i % columns) / columns, Math.floor(i / columns) / rows, 1 / columns, 1 / rows)
      // Mirrors within this one, seen from here.
      const inner = depth > 1 ? this.seenBy(view, Math.min(count, INNER_MIRRORS), m.plane) : []
      if (inner.length > 0) this.drawLevel(view, inner, Math.max(64, w >> 1), Math.max(64, h >> 1), depth - 1, Math.min(count, INNER_MIRRORS))
      else this.hang([], null)
      view.layers.mask = this.layer.mask
      if (this.backdrop.group.visible) this.backdrop.aim(view, w, h)
      target.viewport.set((i % columns) * w, Math.floor(i / columns) * h, w, h)
      target.scissor.copy(target.viewport)
      target.scissorTest = true
      r.setRenderTarget(target)
      r.clear()
      // What stands farther from the mirror than the reach fades out.
      this.source.setReflectionLimit(m.plane, this.settings.reach)
      r.render(this.scene, view)
      this.info.passes++
      return { plane: m.plane, toPicture, tile }
    })
    this.hang(made, target.texture)
    // Room for a coordinate far from the origin, where a float is coarse.
    look.hewMirrorSlack.value = Math.max(1e-3, camera.far * 2e-6)
  }

  private hang(mirrors: { plane: THREE.Plane; toPicture: THREE.Matrix4; tile: THREE.Vector4 }[], texture: THREE.Texture | null): void {
    const look = this.source.mirrorLook
    look.hewMirrorCount.value = mirrors.length
    look.hewMirrorTex.value = texture
    mirrors.forEach((m, i) => {
      look.hewMirrorPlane.value[i].set(m.plane.normal.x, m.plane.normal.y, m.plane.normal.z, m.plane.constant)
      look.hewMirrorMatrix.value[i].copy(m.toPicture)
      look.hewMirrorTile.value[i].copy(m.tile)
    })
  }

  private level(depth: number, w: number, h: number): THREE.WebGLRenderTarget {
    const max = this.renderer.capabilities.maxTextureSize
    const have = this.levels[depth]
    if (have !== undefined && have.width === Math.min(w, max) && have.height === Math.min(h, max)) return have
    have?.dispose()
    const made = new THREE.WebGLRenderTarget(Math.min(w, max), Math.min(h, max), {
      // Not multisampled: the tiles are drawn one after another, and a
      // graphics chip may drop the others' samples in between.
      type: THREE.HalfFloatType,
      stencilBuffer: false,
    })
    this.levels[depth] = made
    return made
  }

  // -------------------------------------------------------------- the probes

  /** One probe in the middle of each reflective thing, the largest first;
   *  what is left shares the nearest. */
  private placeProbes(): void {
    const boxes = new Map<THREE.MeshStandardMaterial, THREE.Box3>()
    for (const f of this.faces) {
      if (f.geometry.boundingBox === null) f.geometry.computeBoundingBox()
      const box = f.geometry.boundingBox!.clone().applyMatrix4(f.matrix)
      const have = boxes.get(f.material)
      if (have === undefined) boxes.set(f.material, box)
      else have.union(box)
    }
    const size = new THREE.Vector3()
    const wanted = [...boxes].map(([material, box]) => ({ material, at: box.getCenter(new THREE.Vector3()), size: box.getSize(size).length() }))
    wanted.sort((a, b) => b.size - a.size)
    const old = this.probes
    const next: Probe[] = []
    const max = this.grade().probes
    for (const w of wanted) {
      let nearest: Probe | null = null
      for (const p of next) if (nearest === null || p.at.distanceTo(w.at) < nearest.at.distanceTo(w.at)) nearest = p
      if (nearest === null || (next.length < max && nearest.at.distanceTo(w.at) > w.size * 0.25)) {
        // A probe that is already there keeps its picture until the new one
        // is drawn.
        const same = old.findIndex((p) => p.at.distanceTo(w.at) < 1e-4)
        const target = same >= 0 ? old.splice(same, 1)[0].target : null
        nearest = { at: w.at, target, dirty: true }
        next.push(nearest)
      }
      w.material.envMap = nearest.target?.texture ?? this.environment.get()
      w.material.userData.probe = nearest
    }
    for (const p of old) p.target?.dispose()
    this.probes = next
  }

  /** Draws one probe that is out of date, when the model rests. */
  private drawProbe(camera: ViewCamera, now: number, moving: boolean): void {
    this.info.probes = this.probes.filter((p) => p.target !== null).length
    const probe = this.probes.find((p) => p.dirty)
    if (probe === undefined || moving || now - this.changedAt < PROBE_REST_MS) return
    const size = this.grade().probe
    const r = this.renderer
    if (this.cube === null || this.cubeTarget === null || this.cubeTarget.width !== size) {
      this.cubeTarget?.dispose()
      this.cubeTarget = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false })
      this.cube = new THREE.CubeCamera(0.01, 100, this.cubeTarget)
      this.cube.coordinateSystem = r.coordinateSystem
      this.cube.updateCoordinateSystem()
    }
    this.pmrem ??= new THREE.PMREMGenerator(r)
    this.studio ??= buildStudioScene()
    const cube = this.cube
    const saved = {
      target: r.getRenderTarget(), autoClear: r.autoClear, clear: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(),
      background: this.scene.background, backdrop: this.backdrop.group.visible,
    }
    this.source.setFacesLayer(REFLECTED_LAYER, true)
    for (const l of this.lights) l.layers.enable(REFLECTED_LAYER)
    // Reflective faces in a probe show the studio: a probe of probes would
    // never come to rest.
    const look = this.source.mirrorLook
    look.hewMirrorCount.value = 0
    try {
      this.scene.background = null
      r.setClearColor(0x000000, 0)
      r.autoClear = false
      cube.children.forEach((child, face) => {
        const view = child as THREE.PerspectiveCamera
        r.setRenderTarget(this.cubeTarget, face)
        r.clear()
        cube.position.set(0, 0, 0)
        view.near = 0.1
        view.far = 100
        view.updateProjectionMatrix()
        cube.updateMatrixWorld(true)
        view.layers.mask = 1
        r.render(this.studio!, view)
        r.clearDepth()
        cube.position.copy(probe.at)
        view.near = Math.max(camera.near, 0.001)
        view.far = this.settings.reach > 0 ? this.settings.reach : Math.max(camera.far, 1)
        view.updateProjectionMatrix()
        cube.updateMatrixWorld(true)
        view.layers.mask = this.layer.mask
        r.render(this.scene, view)
      })
      const old = probe.target
      probe.target = this.pmrem.fromCubemap(this.cubeTarget.texture as THREE.CubeTexture)
      probe.dirty = false
      for (const f of this.faces) if (f.material.userData.probe === probe) f.material.envMap = probe.target.texture
      old?.dispose()
      this.info.probes = this.probes.filter((p) => p.target !== null).length
    } finally {
      this.source.setFacesLayer(REFLECTED_LAYER, false)
      for (const l of this.lights) l.layers.disable(REFLECTED_LAYER)
      this.backdrop.group.visible = saved.backdrop
      this.scene.background = saved.background
      r.setClearColor(saved.clear, saved.alpha)
      r.autoClear = saved.autoClear
      r.setRenderTarget(saved.target)
    }
  }

  // -------------------------------------------------------------------------

  /** Back to the studio alone, with nothing kept on the graphics card. */
  private release(): void {
    this.hang([], null)
    for (const f of this.faces) f.material.envMap = this.environment.get()
    for (const l of this.levels) l?.dispose()
    this.levels = []
    for (const p of this.probes) p.target?.dispose()
    this.probes = []
    this.faces = []
    this.mirrors = []
    this.cubeTarget?.dispose()
    this.cubeTarget = null
    this.cube = null
    this.pmrem?.dispose()
    this.pmrem = null
  }

  /** After the graphics context came back: everything drawn is gone. */
  reset(): void {
    this.release()
    this.revision = -1
  }

  dispose(): void {
    if (this.pending !== null) clearTimeout(this.pending)
    this.release()
    this.studio?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
    this.studio = null
  }
}
