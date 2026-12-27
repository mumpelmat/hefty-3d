/**
 * styleBackdrop — what a style draws behind the model: a color or a
 * gradient, a paper, a picture, the sky, the ground, and the watermarks that
 * lie behind.
 *
 * One rectangle over the whole view, drawn first and without depth, so the
 * model always wins, like the ground grid (`InfiniteGrid.ts`). Sky and
 * ground follow the camera (the shader works out where each pixel looks);
 * paper and picture are fixed to the view like a sheet.
 *
 * `cover` is the same rectangle a second time, drawn only where a face is:
 * the hidden-line style's faces show the backdrop, so nothing shows through
 * them.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'
import type { GroundPattern, Hex, MarkPlace, Paper, StyleSettings, Watermark } from '../styles/styleSettings'
import { GROUND_PATTERNS, MAX_WATERMARKS, PAPERS } from '../styles/styleSettings'

const VERTEX = `
  varying vec2 vUv;
  uniform float uDepth;
  void main() { vUv = uv; gl_Position = vec4( position.xy, uDepth, 1.0 ); }
`

/** Noise and the color space, shared with the line pass. Colors are mixed
 *  as the screen shows them (sRGB), the way they were picked. */
export const STYLE_GLSL = `
  float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  float vnoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
  float fbm( vec2 p ) { return 0.5 * vnoise( p ) + 0.3 * vnoise( p * 2.1 + 7.3 ) + 0.2 * vnoise( p * 4.3 + 1.7 ); }
  vec3 toLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }
  vec3 toScreen( vec3 c ) { return mix( c * 12.92, 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
`

const FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uSize;        // the view in CSS pixels
  uniform vec3 uColor, uBottom, uInk;
  uniform float uGradient;
  uniform int uPaper;
  uniform sampler2D uPicture;
  uniform float uPictureAlpha, uPictureAspect, uPictureCover;
  uniform float uSky; uniform vec3 uSkyColor, uHorizon;
  uniform float uGround; uniform vec3 uGroundColor; uniform int uPattern; uniform float uGroundAlpha;
  uniform vec3 uEye, uForward, uRight, uUp;
  uniform float uParallel;
  uniform sampler2D uMark0, uMark1;
  uniform vec4 uMarkBox0, uMarkBox1;  // left, bottom, width, height in the view (0..1)
  uniform vec2 uMarkUse0, uMarkUse1;  // opacity, tiled
  ${STYLE_GLSL}

  float lineAt( float x, float cell, float w ) {
    float d = abs( fract( x / cell - 0.5 ) - 0.5 ) * cell;
    return 1.0 - smoothstep( w * 0.5 - 0.5, w * 0.5 + 0.5, d );
  }

  vec3 paper( vec3 c, vec2 px ) {
    if ( uPaper == 1 ) {           // drawing paper: grain and soft clouds
      c += ( fbm( px * 0.012 ) - 0.5 ) * 0.03 + ( hash( floor( px ) ) - 0.5 ) * 0.025;
    } else if ( uPaper == 2 ) {    // kraft: long fibers over a rough tone
      float f = vnoise( vec2( px.x * 0.035 + vnoise( px * 0.01 ) * 6.0, px.y * 0.6 ) );
      float g = vnoise( vec2( px.x * 0.5, px.y * 0.05 ) );
      c = mix( c, uInk, smoothstep( 0.72, 0.95, f ) * 0.35 + smoothstep( 0.78, 1.0, g ) * 0.25 );
      c += ( fbm( px * 0.02 ) - 0.5 ) * 0.05 + ( hash( floor( px ) ) - 0.5 ) * 0.04;
    } else if ( uPaper == 3 ) {    // a board wiped with a dry sponge
      float s = fbm( vec2( px.x * 0.004 + px.y * 0.002, px.y * 0.012 ) + fbm( px * 0.003 ) * 2.0 );
      c = mix( c, uInk, smoothstep( 0.35, 0.85, s ) * 0.16 );
      c = mix( c, uInk, smoothstep( 0.8, 1.0, hash( floor( px * 0.8 ) ) ) * 0.05 );
    } else if ( uPaper == 4 ) {    // squares, every fifth line stronger
      float g = max( lineAt( px.x, 24.0, 1.0 ), lineAt( px.y, 24.0, 1.0 ) ) * 0.35;
      g = max( g, max( lineAt( px.x, 120.0, 1.2 ), lineAt( px.y, 120.0, 1.2 ) ) * 0.8 );
      c = mix( c, uInk, g );
    } else if ( uPaper == 5 ) {    // graph paper: 1, 5 and 10 millimeters
      float mm = 96.0 / 25.4;
      float g = max( lineAt( px.x, mm, 0.6 ), lineAt( px.y, mm, 0.6 ) ) * 0.22;
      g = max( g, max( lineAt( px.x, mm * 5.0, 0.8 ), lineAt( px.y, mm * 5.0, 0.8 ) ) * 0.45 );
      g = max( g, max( lineAt( px.x, mm * 10.0, 1.1 ), lineAt( px.y, mm * 10.0, 1.1 ) ) * 0.8 );
      c = mix( c, uInk, g );
    } else if ( uPaper == 6 ) {    // dots
      vec2 q = ( fract( px / 20.0 - 0.5 ) - 0.5 ) * 20.0;
      c = mix( c, uInk, 1.0 - smoothstep( 0.8, 1.6, length( q ) ) );
    } else if ( uPaper == 7 ) {    // canvas weave
      float w = sin( px.x * 1.6 ) * 0.5 + sin( px.y * 1.6 ) * 0.5;
      c = mix( c, uInk, 0.10 + 0.10 * w + 0.12 * ( fbm( px * 0.03 ) - 0.5 ) );
    }
    return clamp( c, 0.0, 1.0 );
  }

  // The ground at world point p (meters), with a pixel w meters wide: detail
  // finer than that melts into its mean, so nothing flickers in the distance.
  vec3 groundAt( vec3 c, vec2 p, float w ) {
    float far = 1.0 - smoothstep( 0.15, 1.2, w );
    float fine = 1.0 - smoothstep( 0.004, 0.05, w );
    if ( uPattern == 1 ) {
      float big = fbm( p * 0.35 ) - 0.5;
      float tufts = fbm( p * 7.0 ) - 0.5;
      float blades = vnoise( p * 95.0 ) * 0.6 + hash( floor( p * 210.0 ) ) * 0.4 - 0.5;
      c *= 1.0 + big * 0.5 * far + tufts * 0.45 * ( 1.0 - smoothstep( 0.02, 0.2, w ) ) + blades * 0.55 * fine;
      c.r += big * 0.08 * far;
    } else if ( uPattern == 2 ) {
      float drift = fbm( vec2( p.x * 0.25, p.y * 0.12 ) ) - 0.5;
      c += vec3( 0.75, 0.9, 1.0 ) * drift * 0.10 * far + ( hash( floor( p * 180.0 ) ) - 0.5 ) * 0.05 * fine;
    } else if ( uPattern == 3 ) {
      float dune = sin( p.y * 9.0 + fbm( p * 0.9 ) * 9.0 ) * 0.5;
      c *= 1.0 + dune * 0.08 * ( 1.0 - smoothstep( 0.02, 0.3, w ) ) + ( fbm( p * 0.2 ) - 0.5 ) * 0.15 * far + ( hash( floor( p * 250.0 ) ) - 0.5 ) * 0.15 * fine;
    } else if ( uPattern == 4 ) {
      float row = floor( p.y / 0.14 );
      float x = p.x + hash( vec2( row, 3.0 ) ) * 2.4;
      float board = floor( x / 2.4 );
      float tone = hash( vec2( board, row ) ) - 0.5;
      float grain = vnoise( vec2( x * 3.0 + tone * 50.0, p.y * 90.0 ) ) - 0.5;
      float gap = min( abs( fract( p.y / 0.14 - 0.5 ) - 0.5 ) * 0.14, abs( fract( x / 2.4 - 0.5 ) - 0.5 ) * 2.4 );
      c *= 1.0 + tone * 0.28 * ( 1.0 - smoothstep( 0.05, 0.4, w ) ) + grain * 0.30 * fine;
      c *= 1.0 - 0.55 * ( 1.0 - smoothstep( 0.0015, 0.0015 + w, gap ) ) * ( 1.0 - smoothstep( 0.02, 0.12, w ) );
    } else if ( uPattern == 5 ) {
      vec2 t = floor( p / 0.6 );
      vec2 e = abs( fract( p / 0.6 - 0.5 ) - 0.5 ) * 0.6;
      c *= 1.0 + ( hash( t ) - 0.5 ) * 0.08 * far + ( fbm( p * 6.0 ) - 0.5 ) * 0.06 * fine;
      c *= 1.0 - 0.25 * ( 1.0 - smoothstep( 0.0025, 0.0025 + w, min( e.x, e.y ) ) ) * ( 1.0 - smoothstep( 0.05, 0.4, w ) );
    } else if ( uPattern == 6 ) {
      c *= 1.0 + ( fbm( p * 0.6 ) - 0.5 ) * 0.2 * far + ( hash( floor( p * 160.0 ) ) - 0.5 ) * 0.5 * fine;
    } else if ( uPattern == 7 ) {
      float wave = sin( p.y * 3.0 + fbm( p * 0.8 ) * 12.0 ) * 0.5 + sin( p.x * 2.1 + p.y * 1.3 + fbm( p * 1.7 ) * 9.0 ) * 0.5;
      c += vec3( 0.7, 0.9, 1.0 ) * wave * 0.07 * ( 1.0 - smoothstep( 0.05, 0.6, w ) );
    }
    return clamp( c, 0.0, 1.0 );
  }

  vec3 mark( vec3 c, sampler2D tex, vec4 box, vec2 use ) {
    if ( use.x <= 0.0 ) return c;
    vec2 q = ( vUv - box.xy ) / box.zw;
    if ( use.y > 0.5 ) q = fract( q );
    else if ( q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 ) return c;
    vec4 t = texture2D( tex, q );
    return mix( c, toScreen( t.rgb ), t.a * use.x );
  }

  void main() {
    vec2 px = vec2( vUv.x, 1.0 - vUv.y ) * uSize;
    vec3 c = mix( uColor, uBottom, uGradient * ( 1.0 - vUv.y ) );
    c = paper( c, px );

    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 spread = uRight * ndc.x + uUp * ndc.y;
    vec3 dir = normalize( uForward + spread * ( 1.0 - uParallel ) );
    vec3 from = uEye + spread * uParallel;
    if ( uSky > 0.5 && dir.z > 0.0 ) c = mix( uHorizon, uSkyColor, smoothstep( 0.0, 0.55, dir.z ) );
    if ( uGround > 0.5 ) {
      // The horizon stays soft for one pixel.
      float edge = fwidth( dir.z );
      float down = smoothstep( edge, -edge, dir.z );
      // Seen from below the ground plane there is no ground, as before.
      if ( down > 0.0 && from.z > 0.0 ) {
        float t = from.z / max( -dir.z, 1e-5 );
        vec2 hit = from.xy + dir.xy * t;
        float w = max( length( fwidth( hit ) ) * 0.7, 1e-5 );
        vec3 g = groundAt( uGroundColor, hit, w );
        if ( uSky > 0.5 ) g = mix( g, uHorizon, 0.55 * smoothstep( 0.12, 0.0, -dir.z ) * ( 1.0 - uParallel ) );
        c = mix( c, g, down * uGroundAlpha );
      }
    }
    if ( uPictureAlpha > 0.0 ) {
      float view = uSize.x / uSize.y;
      vec2 k = vec2( 1.0 );
      if ( ( uPictureAspect > view ) == ( uPictureCover > 0.5 ) ) k.x = view / uPictureAspect;
      else k.y = uPictureAspect / view;
      vec2 q = ( vUv - 0.5 ) * k + 0.5;
      if ( q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0 ) {
        vec4 t = texture2D( uPicture, q );
        c = mix( c, toScreen( t.rgb ), t.a * uPictureAlpha );
      }
    }
    c = mark( c, uMark0, uMarkBox0, uMarkUse0 );
    c = mark( c, uMark1, uMarkBox1, uMarkUse1 );
    gl_FragColor = vec4( toLinear( c ), 1.0 );
    #include <colorspace_fragment>
  }
`

/** A color as the picker shows it: the shader mixes in sRGB. */
function screenColor(target: THREE.Color, hex: Hex): void {
  target.setHex(parseInt(hex.slice(1), 16), THREE.LinearSRGBColorSpace)
}

/** The part of the view (0..1, from the bottom left) a watermark takes. A
 *  picture keeps its shape; `size` is its longer side's share of the view. */
export function markBox(place: MarkPlace, size: number, aspect: number, viewW: number, viewH: number): [number, number, number, number] {
  if (place === 'fill') {
    const view = viewW / viewH
    const w = aspect > view ? aspect / view : 1
    const h = aspect > view ? 1 : view / aspect
    return [(1 - w) / 2, (1 - h) / 2, w, h]
  }
  let wPx = size * viewW
  let hPx = wPx / aspect
  if (place !== 'tile' && aspect < 1) {
    hPx = size * viewH
    wPx = hPx * aspect
  }
  const w = wPx / viewW
  const h = hPx / viewH
  if (place === 'tile') return [0, 1 - h, w, h]
  const mx = 16 / viewW
  const my = 16 / viewH
  const x = place.endsWith('left') ? mx : place.endsWith('right') ? 1 - w - mx : (1 - w) / 2
  const y = place.startsWith('bottom') ? my : place.startsWith('top') ? 1 - h - my : (1 - h) / 2
  return [x, y, w, h]
}

/** Where a picture of the style comes from, once it is decoded. */
export type PictureOf = (name: string) => THREE.Texture | null

const aspectOf = (t: THREE.Texture | null): number => {
  const image = t?.image as { width?: number; height?: number } | undefined
  return image?.width && image.height ? image.width / image.height : 1
}

export class StyleBackdrop {
  readonly group = new THREE.Group()
  private readonly material: THREE.ShaderMaterial
  private readonly coverMaterial: THREE.ShaderMaterial
  private readonly geometry = new THREE.PlaneGeometry(2, 2)
  private readonly cover: THREE.Mesh
  private readonly empty: THREE.DataTexture
  private style: StyleSettings | null = null
  private pictureOf: PictureOf = () => null
  private view = { w: 1, h: 1 }

  constructor() {
    this.empty = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    this.empty.needsUpdate = true
    const uniforms = {
      uDepth: { value: 0 },
      uSize: { value: new THREE.Vector2(1, 1) },
      uColor: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uInk: { value: new THREE.Color() },
      uGradient: { value: 0 },
      uPaper: { value: 0 },
      uPicture: { value: this.empty as THREE.Texture },
      uPictureAlpha: { value: 0 },
      uPictureAspect: { value: 1 },
      uPictureCover: { value: 1 },
      uSky: { value: 0 },
      uSkyColor: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGround: { value: 0 },
      uGroundColor: { value: new THREE.Color() },
      uPattern: { value: 0 },
      uGroundAlpha: { value: 1 },
      uEye: { value: new THREE.Vector3() },
      uForward: { value: new THREE.Vector3(0, 1, 0) },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 0, 1) },
      uParallel: { value: 0 },
      uMark0: { value: this.empty as THREE.Texture },
      uMark1: { value: this.empty as THREE.Texture },
      uMarkBox0: { value: new THREE.Vector4(0, 0, 1, 1) },
      uMarkBox1: { value: new THREE.Vector4(0, 0, 1, 1) },
      uMarkUse0: { value: new THREE.Vector2() },
      uMarkUse1: { value: new THREE.Vector2() },
    }
    this.material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, depthTest: false, depthWrite: false })
    // The same picture, at the far end of the depth range and only in front
    // of what is nearer than that: on the faces.
    this.coverMaterial = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...uniforms, uDepth: { value: 1 } },
      depthTest: true,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(this.geometry, this.material)
    mesh.frustumCulled = false
    mesh.renderOrder = -3
    this.cover = new THREE.Mesh(this.geometry, this.coverMaterial)
    this.cover.frustumCulled = false
    // After every face and before the drawing on the ground.
    this.cover.renderOrder = 0.5
    this.group.name = 'StyleBackdrop'
    this.group.add(mesh, this.cover)
    this.group.visible = false
  }

  /** The style to draw; null draws nothing. */
  setStyle(style: StyleSettings | null, pictureOf: PictureOf): void {
    this.style = style
    this.pictureOf = pictureOf
    this.group.visible = style !== null
    if (style === null) return
    const u = this.material.uniforms
    const { background, sky, ground } = style
    screenColor(u.uColor.value as THREE.Color, background.color)
    screenColor(u.uBottom.value as THREE.Color, background.bottom ?? background.color)
    screenColor(u.uInk.value as THREE.Color, background.ink)
    u.uGradient.value = background.bottom === null ? 0 : 1
    u.uPaper.value = PAPERS.indexOf(background.paper satisfies Paper)
    const picture = background.picture === null ? null : pictureOf(background.picture.image)
    u.uPicture.value = picture ?? this.empty
    u.uPictureAlpha.value = picture === null ? 0 : (background.picture?.opacity ?? 0)
    u.uPictureAspect.value = aspectOf(picture)
    u.uPictureCover.value = background.picture?.fit === 'contain' ? 0 : 1
    u.uSky.value = sky.show ? 1 : 0
    screenColor(u.uSkyColor.value as THREE.Color, sky.color)
    screenColor(u.uHorizon.value as THREE.Color, sky.horizon)
    u.uGround.value = ground.show ? 1 : 0
    screenColor(u.uGroundColor.value as THREE.Color, ground.color)
    u.uPattern.value = GROUND_PATTERNS.indexOf(ground.pattern satisfies GroundPattern)
    u.uGroundAlpha.value = ground.opacity
    this.cover.visible = style.faces.mode === 'hidden'
    this.placeMarks()
  }

  private placeMarks(): void {
    if (this.style === null) return
    const behind = this.style.watermarks.filter((w) => !w.front)
    for (let i = 0; i < MAX_WATERMARKS; i++) {
      placeMark(this.material.uniforms, String(i), behind[i], this.pictureOf, this.empty, this.view.w, this.view.h)
    }
  }

  /** Follow the camera. `w` and `h`: the view in CSS pixels. Before every
   *  render. */
  update(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, w: number, h: number): void {
    if (this.style === null) return
    const u = this.material.uniforms
    if (w !== this.view.w || h !== this.view.h) {
      this.view = { w, h }
      this.placeMarks()
    }
    ;(u.uSize.value as THREE.Vector2).set(w, h)
    camera.updateMatrixWorld()
    const e = camera.matrixWorld.elements
    ;(u.uEye.value as THREE.Vector3).set(e[12], e[13], e[14])
    ;(u.uForward.value as THREE.Vector3).set(-e[8], -e[9], -e[10])
    // What the projection makes of one unit ahead: half the view's width
    // and height there, a shifted or zoomed view included.
    const p = camera.projectionMatrix.elements
    ;(u.uRight.value as THREE.Vector3).set(e[0], e[1], e[2]).multiplyScalar(1 / p[0])
    ;(u.uUp.value as THREE.Vector3).set(e[4], e[5], e[6]).multiplyScalar(1 / p[5])
    u.uParallel.value = (camera as THREE.OrthographicCamera).isOrthographicCamera === true ? 1 : 0
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.coverMaterial.dispose()
    this.empty.dispose()
  }
}

function placeMark(
  u: Record<string, THREE.IUniform>,
  i: string,
  mark: Watermark | undefined,
  pictureOf: PictureOf,
  empty: THREE.Texture,
  w: number,
  h: number,
): void {
  const texture = mark === undefined ? null : pictureOf(mark.image)
  u[`uMark${i}`].value = texture ?? empty
  ;(u[`uMarkUse${i}`].value as THREE.Vector2).set(
    texture === null || mark === undefined ? 0 : mark.opacity,
    mark?.place === 'tile' ? 1 : 0,
  )
  if (texture !== null && mark !== undefined) {
    ;(u[`uMarkBox${i}`].value as THREE.Vector4).set(...markBox(mark.place, mark.size, aspectOf(texture), w, h))
  }
}

const FRONT_FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uMark0, uMark1;
  uniform vec4 uMarkBox0, uMarkBox1;
  uniform vec2 uMarkUse0, uMarkUse1;
  vec4 mark( vec4 under, sampler2D tex, vec4 box, vec2 use ) {
    if ( use.x <= 0.0 ) return under;
    vec2 q = ( vUv - box.xy ) / box.zw;
    if ( use.y > 0.5 ) q = fract( q );
    else if ( q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 ) return under;
    vec4 t = texture2D( tex, q );
    float a = t.a * use.x;
    return vec4( t.rgb * a, a ) + under * ( 1.0 - a );
  }
  void main() {
    vec4 c = mark( vec4( 0.0 ), uMark0, uMarkBox0, uMarkUse0 );
    c = mark( c, uMark1, uMarkBox1, uMarkUse1 );
    if ( c.a <= 0.0 ) discard;
    gl_FragColor = vec4( c.rgb / c.a, c.a );
    #include <colorspace_fragment>
  }
`

/** The watermarks in front of the model, drawn after everything else. */
export class FrontMarks {
  private readonly material: THREE.ShaderMaterial
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly geometry = new THREE.PlaneGeometry(2, 2)
  private readonly empty = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)

  constructor() {
    this.empty.needsUpdate = true
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRONT_FRAGMENT,
      uniforms: {
        uDepth: { value: 0 },
        uMark0: { value: this.empty as THREE.Texture },
        uMark1: { value: this.empty as THREE.Texture },
        uMarkBox0: { value: new THREE.Vector4(0, 0, 1, 1) },
        uMarkBox1: { value: new THREE.Vector4(0, 0, 1, 1) },
        uMarkUse0: { value: new THREE.Vector2() },
        uMarkUse1: { value: new THREE.Vector2() },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
    const quad = new THREE.Mesh(this.geometry, this.material)
    quad.frustumCulled = false
    this.scene.add(quad)
  }

  /** Draws the marks over what the current target holds. */
  render(renderer: THREE.WebGLRenderer, style: StyleSettings, pictureOf: PictureOf, w: number, h: number): void {
    const front = style.watermarks.filter((m) => m.front)
    if (front.length === 0) return
    for (let i = 0; i < MAX_WATERMARKS; i++) {
      placeMark(this.material.uniforms, String(i), front[i], pictureOf, this.empty, w, h)
    }
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    try {
      renderer.render(this.scene, this.camera)
    } finally {
      renderer.autoClear = autoClear
    }
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.empty.dispose()
  }
}
