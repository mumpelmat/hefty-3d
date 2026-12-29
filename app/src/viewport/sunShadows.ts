/**
 * sunShadows — the sun of a document's shadow settings in the viewport: the
 * light it gives, the shadow map, and the ground that shows shadows.
 *
 * The map (three's own) is drawn once and kept: again when the model, a
 * section plane or the sun changes, never for a camera that turns. It is
 * fitted to what is in view, so a room in a large building gets edges as
 * sharp as a small model; a view that leaves the fitted part gets the whole
 * model at once, and a closer fit when it rests.
 *
 * Drawing it is a pass of its own through a layer that holds only faces.
 * What faces the camera is turned to the sun for it, or its shadow would grow
 * thin as the view turns. Off, nothing of this runs.
 */
import * as THREE from 'three'
import type { SunLight } from '../shadows/shadowSettings'
import { MODEL_LIGHT_RIG, MODEL_SUN_POSITION } from './sceneLook'
import { DEPTH_BIAS } from './depthPolicy'

/** The layer the shadow map is drawn from. */
export const SHADOW_LAYER = 26
/** Materials more see-through than this cast no shadow (SketchUp's rule). */
export const CASTS_FROM_OPACITY = 0.7

const FULL_SIZE = 4096
/** While a slider is dragged. */
const COARSE_SIZE = 1024
/** Milliseconds after the last camera move at which the view is at rest. */
const REST_MS = 140
/** The ground shows a shadow up to this many times as long as the model is
 *  high: at sunset it has no end. */
const MAX_GROUND_REACH = 60

/** How much a dark ground brightens in the sun: nothing shows a shadow on
 *  black, so there the light is drawn and the shadow left out of it. */
const SUNLIT_GROUND = 0.35
/** How much wider than the shadows the sunlit ground is, fading out. */
const SUNLIT_REACH = 2.4

type ViewCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera

/** What the shadows need of the renderer of the scene. */
export interface ShadowedScene {
  readonly contentRevision: number
  getRenderMode(): string
  forEachVisibleWorldBox(cb: (box: THREE.Box3) => void, opts: { includeSketches: boolean; includeAnnotations: boolean }): void
  /** Puts the faces that cast on `layer` and says whether faces show
   *  shadows; the answer takes them off the layer again. */
  beginShadowPass(layer: number, receive: boolean): () => void
  /** How bright a face without shading is in shadow, 0 to 1. */
  setShadowTone(tone: number): void
}

/** The axes of a view from the sun: `dir` toward it, the others across. */
export interface LightBasis { dir: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; cameraUp: THREE.Vector3 }

export function lightBasis(toSun: readonly [number, number, number]): LightBasis {
  const dir = new THREE.Vector3(...toSun).normalize()
  const cameraUp = Math.abs(dir.z) > 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)
  const right = new THREE.Vector3().crossVectors(cameraUp, dir).normalize()
  return { dir, right, up: new THREE.Vector3().crossVectors(dir, right), cameraUp }
}

/** A rectangle across the light. */
export interface Rect { x0: number; x1: number; y0: number; y1: number }

const area = (r: Rect): number => (r.x1 - r.x0) * (r.y1 - r.y0)
const holds = (r: Rect, s: Rect): boolean => s.x0 >= r.x0 && s.x1 <= r.x1 && s.y0 >= r.y0 && s.y1 <= r.y1
const overlap = (r: Rect, s: Rect): Rect | null => {
  const o = { x0: Math.max(r.x0, s.x0), x1: Math.min(r.x1, s.x1), y0: Math.max(r.y0, s.y0), y1: Math.min(r.y1, s.y1) }
  return o.x1 > o.x0 && o.y1 > o.y0 ? o : null
}
const grown = (r: Rect, share: number): Rect => {
  const dx = (r.x1 - r.x0) * share
  const dy = (r.y1 - r.y0) * share
  return { x0: r.x0 - dx, x1: r.x1 + dx, y0: r.y0 - dy, y1: r.y1 + dy }
}

function rectOf(points: readonly THREE.Vector3[], b: LightBasis): Rect | null {
  if (points.length === 0) return null
  const r: Rect = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  for (const p of points) {
    const x = p.dot(b.right)
    const y = p.dot(b.up)
    r.x0 = Math.min(r.x0, x)
    r.x1 = Math.max(r.x1, x)
    r.y0 = Math.min(r.y0, y)
    r.y1 = Math.max(r.y1, y)
  }
  return r
}

export function boxCorners(b: THREE.Box3): THREE.Vector3[] {
  return Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))
}

/** Six sides of a body with eight corners numbered like `boxCorners`. */
const SIDES = [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]]

function inward(corners: readonly THREE.Vector3[]): THREE.Plane[] {
  const middle = corners.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(8)
  return SIDES.map((s) => {
    const p = new THREE.Plane().setFromCoplanarPoints(corners[s[0]], corners[s[1]], corners[s[2]])
    return p.distanceToPoint(middle) < 0 ? p.negate() : p
  })
}

function clipped(polygon: THREE.Vector3[], planes: readonly THREE.Plane[]): THREE.Vector3[] {
  let points = polygon
  for (const plane of planes) {
    const out: THREE.Vector3[] = []
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length]
      const a = plane.distanceToPoint(p)
      const b = plane.distanceToPoint(q)
      if (a >= 0) out.push(p)
      if (a * b < 0) out.push(p.clone().lerp(q, a / (a - b)))
    })
    points = out
    if (points.length === 0) break
  }
  return points
}

/** Points whose hull is what two bodies of eight corners share. */
export function sharedPoints(a: readonly THREE.Vector3[], b: readonly THREE.Vector3[]): THREE.Vector3[] {
  const inA = inward(a)
  const inB = inward(b)
  return SIDES.flatMap((s) => [
    ...clipped(s.map((i) => a[i]), inB),
    ...clipped(s.map((i) => b[i]), inA),
  ])
}

function viewCorners(camera: ViewCamera): THREE.Vector3[] {
  return Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).unproject(camera))
}

/** The part of the ground a model in `box` can throw a shadow on. */
export function groundReach(box: THREE.Box3, dir: THREE.Vector3): THREE.Box3 {
  const out = new THREE.Box3()
  for (const c of boxCorners(box)) {
    const h = Math.max(0, c.z)
    const far = Math.min(MAX_GROUND_REACH, Math.hypot(dir.x, dir.y) / Math.max(1e-6, dir.z)) * h
    const flat = Math.hypot(dir.x, dir.y) || 1
    out.expandByPoint(new THREE.Vector3(c.x, c.y, 0))
    out.expandByPoint(new THREE.Vector3(c.x - (dir.x / flat) * far, c.y - (dir.y / flat) * far, 0))
  }
  return out
}

/** The stretch of the light the map covers: `rect` at 4 times its need, or
 *  more, is worth a closer fit once the view rests. */
export function chooseRect(current: Rect | null, need: Rect, whole: Rect, moving: boolean): Rect {
  const snug = overlap(grown(need, 0.12), whole) ?? whole
  if (current !== null && holds(current, need) && (moving || area(current) <= 4 * area(snug))) return current
  return moving || area(whole) <= 2 * area(snug) ? whole : snug
}

export class SunShadows {
  /** The ground that shows shadows and nothing else. */
  readonly ground: THREE.Mesh
  /** What was drawn last, for the debug readout and tests. */
  readonly info = { on: false, drawn: false, passes: 0, size: 0, texel: 0 }
  private readonly groundMaterial = new THREE.ShadowMaterial({
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: DEPTH_BIAS.FACE + 1, polygonOffsetUnits: DEPTH_BIAS.FACE + 1,
  })
  private readonly sunlit = { value: 0 }
  private light: SunLight | null = null
  private darkGround = false
  /** The frame blends in linear light, as a page does and the canvas does not. */
  private linear = false
  private theme: 'light' | 'dark' = 'light'
  private coarse = false
  private stale = true
  private revision = -1
  private readonly bounds = new THREE.Box3()
  private rect: Rect | null = null
  private lastMove = -Infinity
  private readonly lastView = new THREE.Matrix4()
  private pending: ReturnType<typeof setTimeout> | null = null
  private readonly passTarget = new THREE.WebGLRenderTarget(1, 1)
  private readonly passCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly source: ShadowedScene,
    private readonly ambient: THREE.AmbientLight,
    private readonly sun: THREE.DirectionalLight,
    /** Runs `draw` with what always faces the camera turned to the sun
     *  instead, then turns it back to `camera`. */
    private readonly facingSun: (dir: THREE.Vector3, camera: ViewCamera, draw: () => void) => void,
    private readonly redraw: () => void,
  ) {
    this.groundMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.hewSunlit = this.sunlit
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vHewGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHewGround = position.xy * 2.0;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vHewGround;\nuniform float hewSunlit;')
        .replace(
          'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
          `float hewLit = getShadowMask();
          float hewFade = 1.0 - smoothstep( 0.5, 1.0, length( vHewGround ) );
          gl_FragColor = hewSunlit > 0.0 ? vec4( vec3( 1.0 ), hewSunlit * hewLit * hewFade ) : vec4( color, opacity * ( 1.0 - hewLit ) );`,
        )
    }
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.groundMaterial)
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- object name for debugging
    this.ground.name = 'ShadowGround'
    this.ground.receiveShadow = true
    this.ground.visible = false
    this.ground.renderOrder = -0.5
    this.scene.add(this.ground)
    this.passCamera.layers.set(SHADOW_LAYER)
    this.applyLight()
  }

  /** `coarse`: a slider is being dragged, more is to come. */
  setLight(light: SunLight | null, coarse = false): void {
    if (this.coarse === coarse && JSON.stringify(light) === JSON.stringify(this.light)) return
    this.light = light
    this.coarse = coarse
    this.stale = true
    this.applyLight()
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme
    this.applyLight()
  }

  /** Whether the ground is drawn on a dark background. */
  setDarkGround(dark: boolean): void {
    if (dark === this.darkGround) return
    this.darkGround = dark
    this.stale = true
    this.applyLight()
  }

  /** The light of a printed page: on white paper, in the light given
   *  (undefined: the one that is on). `linear`: the page blends in linear
   *  light. The answer puts the live one back. */
  forPage(light: SunLight | null | undefined, linear = false): () => void {
    const saved = { light: this.light, theme: this.theme, coarse: this.coarse, darkGround: this.darkGround }
    this.theme = 'light'
    this.darkGround = false
    this.linear = linear
    this.setLight(light === undefined ? this.light : light)
    this.stale = true
    this.applyLight()
    return () => {
      this.theme = saved.theme
      this.darkGround = saved.darkGround
      this.linear = false
      this.setLight(saved.light, saved.coarse)
      this.stale = true
      this.applyLight()
      this.ground.visible = false
    }
  }

  private applyLight(): void {
    const rig = MODEL_LIGHT_RIG[this.theme]
    const { light } = this
    this.info.on = light !== null
    if (light === null) {
      this.ambient.intensity = rig.ambient
      this.sun.intensity = rig.directional
      this.sun.position.set(...MODEL_SUN_POSITION)
      this.sun.target.position.set(0, 0, 0)
      this.sun.target.updateMatrixWorld()
      this.source.setShadowTone(1)
      return
    }
    // The dark theme is as much dimmer with shadows as without.
    const bright = MODEL_LIGHT_RIG.light
    const share = (rig.ambient + rig.directional) / (bright.ambient + bright.directional)
    this.ambient.intensity = Math.PI * light.dark * share
    this.sun.intensity = light.toSun === null ? 0 : Math.PI * light.light * share
    if (light.toSun !== null) {
      this.sun.position.set(...light.toSun)
      this.sun.target.position.set(0, 0, 0)
      this.sun.target.updateMatrixWorld()
    }
    // The ground and a face without shading have no light of their own: they
    // darken by as much as a level face would.
    const lit = light.dark + (light.toSun === null ? 0 : light.light * light.toSun[2])
    const tone = lit <= 0 ? 1 : light.dark / lit
    this.source.setShadowTone(tone)
    this.groundMaterial.opacity = 1 - (this.linear ? tone : tone ** (1 / 2.2))
    this.sunlit.value = this.darkGround ? SUNLIT_GROUND * this.groundMaterial.opacity : 0
  }

  /** Brings the map up to date for a frame seen through `camera`. Before the
   *  frame is drawn. `final`: a picture, not a moving view. */
  update(camera: ViewCamera, final = false, now = performance.now()): void {
    const { light } = this
    const toSun = light?.toSun ?? null
    this.info.drawn = false
    if (light === null || toSun === null || (!light.onFaces && !light.onGround) || this.source.getRenderMode() === 'wireframe') {
      this.sun.castShadow = false
      this.ground.visible = false
      return
    }
    camera.updateMatrixWorld()
    if (!camera.matrixWorld.equals(this.lastView)) {
      this.lastView.copy(camera.matrixWorld)
      this.lastMove = now
    }
    const moving = !final && now - this.lastMove < REST_MS
    if (this.revision !== this.source.contentRevision) {
      this.revision = this.source.contentRevision
      this.stale = true
    }
    const basis = lightBasis(toSun)
    const { stale } = this
    this.stale = false
    if (stale) {
      this.facingSun(basis.dir, camera, () => {
        this.bounds.makeEmpty()
        this.source.forEachVisibleWorldBox((b) => this.bounds.union(b), { includeSketches: false, includeAnnotations: false })
        if (!this.bounds.isEmpty()) this.draw(basis, this.pick(camera, basis, null, false))
      })
    } else if (!this.bounds.isEmpty()) {
      const next = this.pick(camera, basis, this.rect, moving)
      if (next !== this.rect) this.facingSun(basis.dir, camera, () => this.draw(basis, next))
      if (moving && this.pick(camera, basis, this.rect, false) !== this.rect) this.wake()
    }
    if (this.bounds.isEmpty()) {
      this.sun.castShadow = false
      this.ground.visible = false
      return
    }
    this.sun.castShadow = true
    this.ground.visible = light.onGround
    this.info.drawn = true
  }

  private wake(): void {
    if (this.pending !== null) clearTimeout(this.pending)
    this.pending = setTimeout(() => {
      this.pending = null
      this.redraw()
    }, REST_MS + 20)
  }

  private pick(camera: ViewCamera, basis: LightBasis, current: Rect | null, moving: boolean): Rect {
    // A flat model has no inside to clip with.
    const box = this.bounds.clone().expandByScalar(Math.max(1e-4, this.bounds.getSize(new THREE.Vector3()).length() * 1e-3))
    const whole = rectOf(boxCorners(box), basis)!
    const seen = box.clone()
    if (this.light!.onGround) seen.union(groundReach(box, basis.dir))
    const inView = rectOf(sharedPoints(boxCorners(seen), viewCorners(camera)), basis)
    const need = inView === null ? null : overlap(inView, whole)
    return need === null ? (current ?? whole) : chooseRect(current, need, whole, moving)
  }

  private draw(basis: LightBasis, rect: Rect): void {
    const { renderer, scene, sun, light } = this
    this.rect = rect
    // Along the light: every caster above, and below the model or as much of
    // the ground as shows a shadow.
    const along = boxCorners(this.bounds).map((c) => c.dot(basis.dir))
    const reach = light!.onGround ? boxCorners(groundReach(this.bounds, basis.dir)).map((c) => c.dot(basis.dir)) : []
    const near = Math.max(...along)
    const far = Math.min(...along, ...reach)
    const pad = Math.max(1e-3, (near - far) * 0.01)
    const depth = near - far + 2 * pad
    const w = rect.x1 - rect.x0
    const h = rect.y1 - rect.y0
    sun.target.position.copy(basis.right).multiplyScalar((rect.x0 + rect.x1) / 2)
      .addScaledVector(basis.up, (rect.y0 + rect.y1) / 2)
      .addScaledVector(basis.dir, far - pad)
    sun.position.copy(sun.target.position).addScaledVector(basis.dir, depth)
    sun.target.updateMatrixWorld()
    const size = Math.min(this.coarse ? COARSE_SIZE : FULL_SIZE, renderer.capabilities.maxTextureSize)
    const { shadow } = sun
    shadow.mapSize.set(size, size)
    const c = shadow.camera
    c.up.copy(basis.cameraUp)
    c.left = -w / 2
    c.right = w / 2
    c.top = h / 2
    c.bottom = -h / 2
    c.near = 0
    c.far = depth
    c.updateProjectionMatrix()
    const texel = Math.max(w, h) / size
    shadow.radius = light!.soft ? 2.5 : 0.5
    // Enough to keep a lit face from shading itself, in map pixels.
    shadow.bias = (-(light!.soft ? 3 : 1.5) * texel) / depth
    shadow.normalBias = 1.5 * texel
    this.info.size = size
    this.info.texel = texel
    this.info.passes++

    const reachBox = groundReach(this.bounds, basis.dir)
    this.ground.position.set((reachBox.min.x + reachBox.max.x) / 2, (reachBox.min.y + reachBox.max.y) / 2, 0)
    const [gx, gy] = [reachBox.max.x - reachBox.min.x, reachBox.max.y - reachBox.min.y]
    const wide = Math.max(gx, gy) * SUNLIT_REACH
    if (this.darkGround) this.ground.scale.set(wide, wide, 1)
    else this.ground.scale.set(gx * 1.02 + texel, gy * 1.02 + texel, 1)

    // The pass sees nothing itself: its camera looks away from the model, and
    // three draws the map ahead of it.
    const b = this.bounds
    this.passCamera.position.copy(b.max).addScalar(b.getSize(new THREE.Vector3()).length() + 10)
    this.passCamera.lookAt(this.passCamera.position.clone().addScalar(1))
    const saved = {
      target: renderer.getRenderTarget(), override: scene.overrideMaterial, background: scene.background, layers: sun.layers.mask,
    }
    const end = this.source.beginShadowPass(SHADOW_LAYER, light!.onFaces)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    sun.castShadow = true
    sun.layers.enable(SHADOW_LAYER)
    scene.overrideMaterial = null
    scene.background = null
    try {
      renderer.setRenderTarget(this.passTarget)
      renderer.render(scene, this.passCamera)
    } finally {
      end()
      sun.layers.mask = saved.layers
      scene.overrideMaterial = saved.override
      scene.background = saved.background
      renderer.setRenderTarget(saved.target)
    }
  }

  dispose(): void {
    if (this.pending !== null) clearTimeout(this.pending)
    this.scene.remove(this.ground)
    this.ground.geometry.dispose()
    this.groundMaterial.dispose()
    this.passTarget.dispose()
    this.sun.shadow.dispose()
  }
}
