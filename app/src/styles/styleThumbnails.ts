/**
 * styleThumbnails — small pictures of a style: a box, a post and a pane on
 * the ground, drawn with the very code the viewport uses, so a tile shows
 * what the style does. They are drawn one after another while the app is
 * idle, on a graphics context of their own that goes away a while after the
 * last, and kept for the session.
 */
import * as THREE from 'three'
import { makeClayable } from '../viewport/clayView'
import { plainFaceLook, ownLook, setFaceLook } from '../viewport/faceLook'
import { axisEdges, edgeLook, setEdgeLook } from '../viewport/edgeLook'
import { StyleView, type PictureSource, type StyledScene } from '../viewport/styleView'
import { MODEL_LIGHT_RIG, MODEL_SUN_POSITION } from '../viewport/sceneLook'
import { TAG_COLORS } from './tagColors'
import type { PictureCamera, StyleSettings } from './styleSettings'
import { coveredFov, pictureView } from './pictureCamera'

export const THUMB_W = 132
export const THUMB_H = 88

const STUDIO_EYE: [number, number, number] = [-3.4, -5.4, 2.7]
const STUDIO_TARGET: [number, number, number] = [0.12, 0, 0.62]
/** What the three things take up. */
const STUDIO_BOX = { min: [-1.2, -1.1, 0], max: [1.57, 0.77, 1.5] }

interface Piece {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>
  edges: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>
}

class Studio implements StyledScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(30, THUMB_W / THUMB_H, 0.1, 200)
  private readonly faces = plainFaceLook()
  private readonly lines = edgeLook()
  private readonly pieces: Piece[] = []
  readonly view: StyleView

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(2)
    this.renderer.setSize(THUMB_W, THUMB_H, false)
    const rig = MODEL_LIGHT_RIG.light
    const sun = new THREE.DirectionalLight(0xffffff, rig.directional)
    sun.position.set(...MODEL_SUN_POSITION)
    this.scene.add(new THREE.AmbientLight(0xffffff, rig.ambient), sun)
    this.camera.up.set(0, 0, 1)
    this.aim(null)
    const upright = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateX(Math.PI / 2)
    this.add(new THREE.BoxGeometry(1.7, 1.2, 0.9).translate(-0.35, 0.1, 0.45), 0xb98552, 0)
    this.add(upright(new THREE.CylinderGeometry(0.42, 0.42, 1.5, 48)).translate(1.15, 0.35, 0.75), 0xb23a33, 1)
    this.add(new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0.75, -0.85, 0.25), 0x4f7fa8, 2)
    this.view = new StyleView(this.renderer, this.scene, () => {})
  }

  private add(geometry: THREE.BufferGeometry, color: number, tag: number): void {
    const material = new THREE.MeshPhongMaterial({ color, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
    material.userData.baseOpacity = 1
    makeClayable(material, this.faces)
    ownLook(material)!.hewTag.value.setHex(TAG_COLORS[tag])
    const mesh = new THREE.Mesh(geometry, material)
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 30), axisEdges(new THREE.LineBasicMaterial(), this.lines))
    this.scene.add(mesh, edges)
    this.pieces.push({ mesh, edges })
  }

  setFacesLayer(layer: number, on: boolean): void {
    for (const p of this.pieces) if (on) p.mesh.layers.enable(layer); else p.mesh.layers.disable(layer)
  }
  setEdgesLayer(layer: number, on: boolean): void {
    for (const p of this.pieces) if (on) p.edges.layers.enable(layer); else p.edges.layers.disable(layer)
  }
  setEdgesDrawn(on: boolean): void {
    this.setEdgesLayer(0, on)
  }
  setMasking(on: boolean): void {
    this.faces.hewMask.value = on ? 1 : 0
  }
  getSectionClipPlanes(): THREE.Plane[] {
    return []
  }

  /** The studio's own view, or the picture's with the three things in it. */
  private aim(picture: PictureCamera | null): void {
    const c = this.camera
    const view = picture === null ? null : pictureView(picture, STUDIO_BOX)
    c.position.set(...(view?.eye ?? STUDIO_EYE))
    c.fov = picture === null ? 30 : coveredFov(picture, THUMB_W / THUMB_H)
    c.lookAt(...(view?.target ?? STUDIO_TARGET))
    c.updateProjectionMatrix()
  }

  async draw(style: StyleSettings, pictures: PictureSource): Promise<string> {
    setFaceLook(this.faces, style.faces, style.axes)
    if (style.faces.mode === 'hidden') {
      this.faces.hewFront.value.set(style.background.color)
      this.faces.hewShade.value = 0
    }
    setEdgeLook(this.lines, style.edges, style.axes)
    for (const p of this.pieces) {
      ownLook(p.mesh.material)!.hewCover.value = style.faces.mode === 'material' ? 0 : 1
      p.edges.material.color.set(style.edges.color)
    }
    // Lines at two thirds of their width: a tile shows the model small.
    const small: StyleSettings = { ...style, edges: { ...style.edges, width: Math.max(1, style.edges.width * 0.62), outline: style.edges.outline * 0.62 } }
    this.view.forgetPictures()
    this.view.setStyle(small, pictures)
    for (let i = 0; i < 100 && !this.view.ready; i++) await new Promise((r) => setTimeout(r, 20))
    this.renderer.setClearColor(style.background.color)
    this.aim(style.background.picture?.camera ?? null)
    this.view.draw(this.scene, this.camera, this, { target: null, width: THUMB_W * 2, height: THUMB_H * 2, scale: 2 }, () => this.renderer.render(this.scene, this.camera))
    return this.renderer.domElement.toDataURL('image/png')
  }

  dispose(): void {
    this.view.dispose()
    for (const p of this.pieces) {
      p.mesh.geometry.dispose()
      p.mesh.material.dispose()
      p.edges.geometry.dispose()
      p.edges.material.dispose()
    }
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** Finished pictures by the settings they show; null is one that could not
 *  be drawn. */
const done = new Map<string, string | null>()
const waiting = new Map<string, { style: StyleSettings; pictures: PictureSource; tell: ((url: string | null) => void)[] }>()
let running = false
/** Setting up is most of the work, and a caller may ask for one picture
 *  after another: the studio stays for a moment. */
let studio: Studio | null = null
let closing: ReturnType<typeof setTimeout> | null = null
const LINGER_MS = 8000

const idle = (): Promise<void> =>
  new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 0)))

async function work(): Promise<void> {
  running = true
  if (closing !== null) clearTimeout(closing)
  try {
    while (waiting.size > 0) {
      await idle()
      const next = waiting.entries().next().value
      if (next === undefined) break
      const [key, job] = next
      let url: string | null = null
      try {
        studio ??= new Studio()
        url = await studio.draw(job.style, job.pictures)
      } catch {
        // No graphics context to spare: the tile keeps its plain colors.
      }
      done.set(key, url)
      waiting.delete(key)
      for (const tell of job.tell) tell(url)
    }
  } finally {
    running = false
    closing = setTimeout(() => {
      studio?.dispose()
      studio = null
    }, LINGER_MS)
  }
}

/** The picture of a style if it is there; else null, and `tell` is called
 *  once it is. */
export function styleThumbnail(style: StyleSettings, pictures: PictureSource, tell: (url: string | null) => void): string | null {
  const key = JSON.stringify(style)
  const have = done.get(key)
  if (have !== undefined) return have
  const job = waiting.get(key)
  if (job !== undefined) job.tell.push(tell)
  else waiting.set(key, { style, pictures, tell: [tell] })
  if (!running) void work()
  return null
}
