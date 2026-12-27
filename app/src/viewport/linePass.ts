/**
 * linePass — a style's edges: their width, the outline around what stands
 * in front of something, and the hand they are drawn in.
 *
 * WebGL draws a line one pixel wide whatever it is asked for, and giving
 * every edge a body of its own would multiply the geometry of a large model.
 * So the edges are drawn thin into a picture of their own (with the faces
 * erasing what they hide), and the picture is thickened: each pixel finds
 * the nearest line, and how far it is says how much ink it gets. The work
 * depends on the size of the view, not on the model.
 *
 * 1. mask: edges and faces, the faces leaving nothing (`faceLook.ts`,
 *    `hewMask`), so a line behind a face is gone. A line keeps its color:
 *    a selected one stays orange.
 * 2. faces: their depth, for the outline (only with one).
 * 3. two passes for the nearest line and the nearest outline.
 * 4. ink: distance to coverage, bent and broken up for a pencil or chalk.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'
import { STYLE_GLSL } from './styleBackdrop'
import { STROKES, type StyleSettings } from '../styles/styleSettings'

/** The layer edges and faces share while the mask is drawn. The print pass
 *  uses 30 and ambient occlusion 29. */
export const LINE_LAYER = 28

/** The widest search, in pixels of the target. */
const MAX_REACH = 40

type LineCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera

/** What the pass needs of the renderer of the scene. */
export interface LineSource {
  /** Put faces and edges on `layer`, or take them off. */
  setFacesLayer(layer: number, on: boolean): void
  setEdgesLayer(layer: number, on: boolean): void
  /** Whether faces only erase (`FaceLook.hewMask`). */
  setMasking(on: boolean): void
  getSectionClipPlanes(): THREE.Plane[]
}

/** Whether a style needs the pass, or thin lines as they are will do. */
export function needsLinePass(s: StyleSettings): boolean {
  return (
    s.faces.mode === 'hidden' ||
    (s.edges.show && (s.edges.width !== 1 || s.edges.stroke !== 'clean')) ||
    s.edges.outline > 0
  )
}

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }'

/** Nearest line (r, g) and outline (b, a) along the row: where, and how much
 *  of the pixel there it covers. An outline pixel is one whose neighbor lies
 *  farther behind it than its own plane goes on: depth in the buffer is
 *  linear across a plane, so a second difference is 0 on any face. */
const ROW = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tMask, tDepth;
  uniform vec2 uTexel;
  uniform int uReach;
  uniform float uOutline, uNear, uFar, uParallel;
  float away( float d ) {
    if ( uParallel > 0.5 ) return uNear + d * ( uFar - uNear );
    return uNear * uFar / ( uFar - d * ( uFar - uNear ) );
  }
  float outlineAt( vec2 uv ) {
    float d = texture2D( tDepth, uv ).x;
    if ( d >= 1.0 ) return 0.0;
    float z = away( d );
    float jump = 0.0;
    for ( int i = 0; i < 2; i++ ) {
      vec2 s = i == 0 ? vec2( uTexel.x, 0.0 ) : vec2( 0.0, uTexel.y );
      float a = texture2D( tDepth, uv - s ).x, b = texture2D( tDepth, uv + s ).x;
      // The plane through this pixel and its neighbor on the other side.
      jump = max( jump, a >= 1.0 ? 1.0 : ( away( a ) - away( clamp( 2.0 * d - b, 0.0, 1.0 ) ) ) / z );
      jump = max( jump, b >= 1.0 ? 1.0 : ( away( b ) - away( clamp( 2.0 * d - a, 0.0, 1.0 ) ) ) / z );
    }
    return smoothstep( 0.008, 0.02, jump );
  }
  void main() {
    vec4 best = vec4( 0.0 );
    float bl = 1e3, bo = 1e3;
    float reach = float( uReach );
    for ( int i = -uReach; i <= uReach; i++ ) {
      float x = float( i );
      vec2 uv = vUv + vec2( x * uTexel.x, 0.0 );
      float c = texture2D( tMask, uv ).a;
      if ( c > 0.1 ) {
        float d = abs( x ) + 1.0 - c;
        if ( d < bl ) { bl = d; best.r = ( x + reach + 1.0 ) / 255.0; best.g = c; }
      }
      if ( uOutline > 0.5 ) {
        float o = outlineAt( uv );
        if ( o > 0.1 ) {
          float d = abs( x ) + 1.0 - o;
          if ( d < bo ) { bo = d; best.b = ( x + reach + 1.0 ) / 255.0; best.a = o; }
        }
      }
    }
    gl_FragColor = best;
  }
`

/** The nearest of all rows: distance to the line, to the outline, and where
 *  the line is (for its color). */
const COLUMN = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tRow;
  uniform vec2 uTexel;
  uniform int uReach;
  void main() {
    float reach = float( uReach );
    float bl = reach + 1.0, bo = reach + 1.0;
    vec2 at = vec2( 0.0 );
    for ( int j = -uReach; j <= uReach; j++ ) {
      float y = float( j );
      vec4 r = texture2D( tRow, vUv + vec2( 0.0, y * uTexel.y ) );
      if ( r.g > 0.0 ) {
        float x = floor( r.r * 255.0 + 0.5 ) - reach - 1.0;
        float d = length( vec2( x, y ) ) + 1.0 - r.g;
        if ( d < bl ) { bl = d; at = vec2( x, y ); }
      }
      if ( r.a > 0.0 ) {
        float x = floor( r.b * 255.0 + 0.5 ) - reach - 1.0;
        bo = min( bo, length( vec2( x, y ) ) + 1.0 - r.a );
      }
    }
    gl_FragColor = vec4( bl / ( reach + 1.0 ), bo / ( reach + 1.0 ), ( at + reach + 1.0 ) / 255.0 );
  }
`

const INK = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tNear, tMask;
  uniform vec2 uSize, uTexel;
  uniform int uReach, uStroke;
  uniform float uWidth, uOutline, uScale;
  uniform vec3 uColor;
  ${STYLE_GLSL}
  // How much ink a line of this width leaves at distance d.
  float ink( float d, float w, float soft ) { return 1.0 - smoothstep( w * 0.5 - soft, w * 0.5 + soft, d ); }
  // Coverage of line and outline at pixel p, and the line's color.
  vec4 stroke( vec2 p, float k, float soft ) {
    vec2 uv = p * uTexel;
    vec4 n = texture2D( tNear, uv );
    float reach = float( uReach ) + 1.0;
    float a = uWidth > 0.0 && n.r < 0.999 ? ink( n.r * reach, uWidth * k, soft ) : 0.0;
    float o = uOutline > 0.0 && n.g < 0.999 ? ink( n.g * reach, uOutline * k, soft ) : 0.0;
    vec4 m = texture2D( tMask, uv + ( floor( n.ba * 255.0 + 0.5 ) - reach ) * uTexel );
    vec3 c = a > 0.0 ? m.rgb / max( m.a, 0.001 ) : uColor;
    return a >= o ? vec4( c, a ) : vec4( uColor, o );
  }
  void main() {
    vec2 p = vUv * uSize;
    vec2 css = p / uScale;
    float soft = 0.5;
    vec4 s;
    if ( uStroke == 0 ) {
      s = stroke( p, 1.0, soft );
    } else if ( uStroke == 1 ) {          // pencil: two passes that miss each other, with grain
      vec2 w1 = ( vec2( vnoise( css * 0.045 ), vnoise( css * 0.045 + 31.0 ) ) - 0.5 ) * 2.4;
      vec2 w2 = ( vec2( vnoise( css * 0.03 + 77.0 ), vnoise( css * 0.03 + 13.0 ) ) - 0.5 ) * 4.2;
      vec4 a = stroke( p + w1 * uScale, 1.0, soft + 0.3 );
      vec4 b = stroke( p + w2 * uScale, 0.8, soft + 0.3 );
      float press = 0.55 + 0.45 * vnoise( css * 0.02 + 5.0 );
      float grain = 0.62 + 0.38 * vnoise( css * 1.7 );
      s = a.a >= b.a * 0.7 ? a : vec4( b.rgb, b.a * 0.7 );
      s.a *= press * grain;
    } else if ( uStroke == 2 ) {          // chalk: soft, dusty, with gaps
      vec2 w = ( vec2( vnoise( css * 0.05 ), vnoise( css * 0.05 + 19.0 ) ) - 0.5 ) * 2.2;
      s = stroke( p + w * uScale, 1.25, uWidth * 0.28 + 0.6 );
      float grain = smoothstep( 0.22, 0.7, vnoise( css * 1.1 ) * 0.6 + hash( floor( css * 1.4 ) ) * 0.5 );
      s.a *= 0.25 + 0.75 * grain;
    } else if ( uStroke == 3 ) {          // crayon: wide, waxy, skipping the paper's valleys
      vec2 w = ( vec2( vnoise( css * 0.03 ), vnoise( css * 0.03 + 47.0 ) ) - 0.5 ) * 4.5;
      float body = 0.8 + 0.45 * vnoise( css * 0.06 + 3.0 );
      s = stroke( p + w * uScale, body, soft + 0.9 );
      s.a *= 0.62 + 0.38 * smoothstep( 0.3, 0.62, vnoise( css * vec2( 0.9, 0.7 ) ) * 0.7 + hash( floor( css ) ) * 0.3 );
    } else if ( uStroke == 4 ) {          // ink: swells and thins
      vec2 w = ( vec2( vnoise( css * 0.02 ), vnoise( css * 0.02 + 9.0 ) ) - 0.5 ) * 1.6;
      s = stroke( p + w * uScale, 0.55 + 0.9 * vnoise( css * 0.035 + 21.0 ), soft );
    } else {                              // marker: even and see-through
      vec2 w = ( vec2( vnoise( css * 0.015 ), vnoise( css * 0.015 + 9.0 ) ) - 0.5 ) * 2.4;
      s = stroke( p + w * uScale, 1.0, soft );
      s.a *= 0.86 + 0.1 * vnoise( css * vec2( 0.4, 0.03 ) );
    }
    if ( s.a <= 0.003 ) discard;
    gl_FragColor = s;
    #include <colorspace_fragment>
  }
`

export class LinePass {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly row: THREE.ShaderMaterial
  private readonly column: THREE.ShaderMaterial
  private readonly ink: THREE.ShaderMaterial
  private readonly depthOnly = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false })
  private targets: { mask: THREE.WebGLRenderTarget; faces: THREE.WebGLRenderTarget; row: THREE.WebGLRenderTarget; near: THREE.WebGLRenderTarget } | null = null
  private readonly layer = new THREE.Layers()

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer
    this.layer.set(LINE_LAYER)
    const plain = { depthTest: false, depthWrite: false, blending: THREE.NoBlending }
    this.row = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: ROW,
      uniforms: {
        tMask: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uReach: { value: 1 },
        uOutline: { value: 0 }, uNear: { value: 0.1 }, uFar: { value: 100 }, uParallel: { value: 0 },
      },
      ...plain,
    })
    this.column = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: COLUMN,
      uniforms: { tRow: { value: null }, uTexel: { value: new THREE.Vector2() }, uReach: { value: 1 } },
      ...plain,
    })
    this.ink = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: INK,
      uniforms: {
        tNear: { value: null }, tMask: { value: null }, uSize: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() },
        uReach: { value: 1 }, uStroke: { value: 0 }, uWidth: { value: 1 }, uOutline: { value: 0 }, uScale: { value: 1 },
        uColor: { value: new THREE.Color() },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.row)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }

  /** Draws the style's lines over what `target` (null: the canvas) holds.
   *  `scale`: pixels of the target to one CSS pixel. */
  render(
    scene: THREE.Scene,
    camera: LineCamera,
    source: LineSource,
    edges: StyleSettings['edges'],
    target: THREE.WebGLRenderTarget | null,
    width: number,
    height: number,
    scale: number,
  ): void {
    const r = this.renderer
    const t = this.ensure(width, height)
    const wide = Math.max(edges.show ? edges.width : 0, edges.outline) * scale
    // Room for the swelling and the bend of a drawn line.
    const reach = Math.min(MAX_REACH, Math.ceil(wide * 0.75 + 2))
    const savedAutoClear = r.autoClear
    const savedLayers = camera.layers.mask
    const savedBackground = scene.background
    const savedOverride = scene.overrideMaterial
    const savedClear = r.getClearColor(new THREE.Color())
    const savedAlpha = r.getClearAlpha()
    r.autoClear = true
    try {
      scene.background = null
      camera.layers.mask = this.layer.mask
      r.setClearColor(0x000000, 0)
      source.setFacesLayer(LINE_LAYER, true)
      if (edges.outline > 0) {
        this.depthOnly.clippingPlanes = source.getSectionClipPlanes()
        scene.overrideMaterial = this.depthOnly
        r.setRenderTarget(t.faces)
        r.render(scene, camera)
        scene.overrideMaterial = savedOverride
      }
      source.setEdgesLayer(LINE_LAYER, edges.show)
      source.setMasking(true)
      r.setRenderTarget(t.mask)
      r.render(scene, camera)
    } finally {
      source.setMasking(false)
      source.setEdgesLayer(LINE_LAYER, false)
      source.setFacesLayer(LINE_LAYER, false)
      scene.overrideMaterial = savedOverride
      scene.background = savedBackground
      camera.layers.mask = savedLayers
      r.setClearColor(savedClear, savedAlpha)
    }

    const texel = (m: THREE.ShaderMaterial): void => {
      ;(m.uniforms.uTexel.value as THREE.Vector2).set(1 / width, 1 / height)
      m.uniforms.uReach.value = reach
    }
    texel(this.row)
    this.row.uniforms.tMask.value = t.mask.texture
    this.row.uniforms.tDepth.value = t.faces.depthTexture
    this.row.uniforms.uOutline.value = edges.outline > 0 ? 1 : 0
    this.row.uniforms.uNear.value = camera.near
    this.row.uniforms.uFar.value = camera.far
    this.row.uniforms.uParallel.value = (camera as THREE.OrthographicCamera).isOrthographicCamera === true ? 1 : 0
    this.draw(this.row, t.row)

    texel(this.column)
    this.column.uniforms.tRow.value = t.row.texture
    this.draw(this.column, t.near)

    texel(this.ink)
    const u = this.ink.uniforms
    u.tNear.value = t.near.texture
    u.tMask.value = t.mask.texture
    ;(u.uSize.value as THREE.Vector2).set(width, height)
    u.uStroke.value = STROKES.indexOf(edges.stroke)
    u.uWidth.value = edges.show ? edges.width * scale : 0
    u.uOutline.value = edges.outline * scale
    u.uScale.value = scale
    ;(u.uColor.value as THREE.Color).set(edges.color)
    r.autoClear = false
    this.draw(this.ink, target)
    r.autoClear = savedAutoClear
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }

  private ensure(w: number, h: number): NonNullable<LinePass['targets']> {
    if (this.targets !== null && this.targets.mask.width === w && this.targets.mask.height === h) return this.targets
    this.free()
    const exact = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, stencilBuffer: false }
    this.targets = {
      mask: new THREE.WebGLRenderTarget(w, h, { ...exact, samples: 4, depthBuffer: true, colorSpace: THREE.SRGBColorSpace }),
      faces: new THREE.WebGLRenderTarget(w, h, { ...exact, depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }),
      row: new THREE.WebGLRenderTarget(w, h, { ...exact, depthBuffer: false }),
      near: new THREE.WebGLRenderTarget(w, h, { ...exact, depthBuffer: false }),
    }
    return this.targets
  }

  /** Free the pictures the pass works in; the next `render` makes them
   *  again. */
  free(): void {
    if (this.targets === null) return
    for (const t of Object.values(this.targets)) t.dispose()
    this.targets.faces.depthTexture?.dispose()
    this.targets = null
  }

  dispose(): void {
    this.free()
    this.quad.geometry.dispose()
    for (const m of [this.row, this.column, this.ink, this.depthOnly]) m.dispose()
  }
}
