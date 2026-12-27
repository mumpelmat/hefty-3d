/**
 * styleView — draws a frame in a style: the backdrop, the scene with its
 * faces as the style colors them (`SceneRenderer.setStyle`), the style's
 * lines, and the watermarks in front. Without a style it does nothing and
 * the frame is drawn as ever.
 */
import * as THREE from 'three'
import { styleImages, type StyleSettings } from '../styles/styleSettings'
import { FrontMarks, StyleBackdrop } from './styleBackdrop'
import { LinePass, needsLinePass, type LineSource } from './linePass'

/** The bytes of a style's picture, or null when there is none. */
export type PictureSource = (name: string) => Promise<Blob | null>

/** What the frame needs of the renderer of the scene. */
export interface StyledScene extends LineSource {
  setEdgesDrawn(on: boolean): void
}

type StyleCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera

/** Where a frame goes: `null` is the canvas. `scale`: pixels of it to one
 *  CSS pixel. */
export interface FrameTarget {
  target: THREE.WebGLRenderTarget | null
  width: number
  height: number
  scale: number
}

async function decode(blob: Blob): Promise<THREE.Texture> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const texture = new THREE.Texture(image)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    texture.needsUpdate = true
    return texture
  } finally {
    // Decoded, the image no longer needs its source.
    URL.revokeObjectURL(url)
  }
}

export class StyleView {
  private readonly renderer: THREE.WebGLRenderer
  private readonly backdrop = new StyleBackdrop()
  private readonly marks = new FrontMarks()
  private readonly lines: LinePass
  /** Decoded pictures by name; null is one that cannot be read. */
  private readonly pictures = new Map<string, THREE.Texture | null>()
  private readonly loading = new Set<string>()
  private current: StyleSettings | null = null
  private source: PictureSource = () => Promise.resolve(null)
  private disposed = false

  /** `redraw` is called when a picture has arrived. */
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, private readonly redraw: () => void) {
    this.renderer = renderer
    this.lines = new LinePass(renderer)
    scene.add(this.backdrop.group)
  }

  get style(): StyleSettings | null {
    return this.current
  }

  /** The backdrop's own object, for a pass that draws without it. */
  get backdropGroup(): THREE.Object3D {
    return this.backdrop.group
  }

  setStyle(style: StyleSettings | null, source: PictureSource): void {
    this.current = style
    this.source = source
    this.show()
    if (style === null) {
      this.lines.free()
      return
    }
    if (!needsLinePass(style)) this.lines.free()
    for (const name of styleImages(style)) this.load(name)
  }

  private show(): void {
    this.backdrop.setStyle(this.current, this.pictureOf)
  }

  private readonly pictureOf = (name: string): THREE.Texture | null => this.pictures.get(name) ?? null

  private load(name: string): void {
    if (this.pictures.has(name) || this.loading.has(name)) return
    this.loading.add(name)
    void this.source(name)
      .then((blob) => (blob === null ? null : decode(blob)))
      .catch(() => null)
      .then((texture) => {
        this.loading.delete(name)
        if (this.disposed) {
          texture?.dispose()
          return
        }
        this.pictures.set(name, texture)
        this.show()
        this.redraw()
      })
  }

  /** Whether every picture of the style is there (or known to be missing). */
  get ready(): boolean {
    return this.current === null || styleImages(this.current).every((n) => this.pictures.has(n))
  }

  /** Forget the pictures: another document may use a name for its own. */
  forgetPictures(): void {
    for (const t of this.pictures.values()) t?.dispose()
    this.pictures.clear()
  }

  /** Draws a frame: `base` renders the scene to the canvas, or to
   *  `out.target`. */
  draw(scene: THREE.Scene, camera: StyleCamera, source: StyledScene, out: FrameTarget, base: () => void): void {
    const style = this.current
    if (style === null) {
      base()
      return
    }
    const w = out.width / out.scale
    const h = out.height / out.scale
    this.backdrop.update(camera, w, h)
    const ownLines = needsLinePass(style)
    const plainLines = style.edges.show && !ownLines
    if (!plainLines) source.setEdgesDrawn(false)
    try {
      base()
    } finally {
      if (!plainLines) source.setEdgesDrawn(true)
    }
    if (ownLines) this.lines.render(scene, camera, source, style.edges, out.target, out.width, out.height, out.scale)
    this.drawMarks(out)
  }

  /** The lines and the marks alone, over what `out` already holds. */
  drawOver(scene: THREE.Scene, camera: StyleCamera, source: StyledScene, out: FrameTarget, withMarks: boolean): void {
    const style = this.current
    if (style === null) return
    if (needsLinePass(style)) this.lines.render(scene, camera, source, style.edges, out.target, out.width, out.height, out.scale)
    if (withMarks) this.drawMarks(out)
  }

  private drawMarks(out: FrameTarget): void {
    if (this.current === null) return
    this.renderer.setRenderTarget(out.target)
    this.marks.render(this.renderer, this.current, this.pictureOf, out.width / out.scale, out.height / out.scale)
  }

  /** Fit the backdrop to a camera and a view, for a caller that renders the
   *  scene itself. */
  aim(camera: StyleCamera, width: number, height: number): void {
    this.backdrop.update(camera, width, height)
  }

  dispose(): void {
    this.disposed = true
    this.forgetPictures()
    this.backdrop.group.removeFromParent()
    this.backdrop.dispose()
    this.marks.dispose()
    this.lines.dispose()
  }
}
