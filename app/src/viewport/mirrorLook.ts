/**
 * mirrorLook — what a reflective face needs to show the model in a flat
 * mirror (`sceneReflections.ts` draws the pictures). The mirrors of a frame
 * are planes with a picture each, all in one texture. A face finds out for
 * itself whether it lies in one of them, so nothing about its geometry
 * changes and a box with six mirrored sides needs no splitting up.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'

/** Most mirrors one frame can have. */
export const MAX_MIRRORS = 6

type Uniform<T> = { value: T }

/** The uniforms all reflective materials of one renderer share. */
export interface MirrorLook {
  hewMirrorCount: Uniform<number>
  hewMirrorTex: Uniform<THREE.Texture | null>
  /** The plane: normal and constant, in world space. */
  hewMirrorPlane: Uniform<THREE.Vector4[]>
  /** World point to the mirror's picture (0..1). */
  hewMirrorMatrix: Uniform<THREE.Matrix4[]>
  /** The picture's place in the texture: offset and size. */
  hewMirrorTile: Uniform<THREE.Vector4[]>
  /** How many points a rough mirror is blurred over. */
  hewMirrorTaps: Uniform<number>
  /** How far off a plane a point may lie and still be in it, in meters. */
  hewMirrorSlack: Uniform<number>
  /** The least blur, as a share of the picture: a coarse one shows no
   *  steps. */
  hewMirrorSoft: Uniform<number>
}

export function noMirrors(): MirrorLook {
  const many = <T>(make: () => T): T[] => Array.from({ length: MAX_MIRRORS }, make)
  return {
    hewMirrorCount: { value: 0 },
    hewMirrorTex: { value: null },
    hewMirrorPlane: { value: many(() => new THREE.Vector4()) },
    hewMirrorMatrix: { value: many(() => new THREE.Matrix4()) },
    hewMirrorTile: { value: many(() => new THREE.Vector4(0, 0, 1, 1)) },
    hewMirrorTaps: { value: 1 },
    hewMirrorSlack: { value: 1e-3 },
    hewMirrorSoft: { value: 0 },
  }
}

/** Above this roughness a face shows no sharp picture any more: the
 *  environment alone will do. */
export const MIRROR_MAX_ROUGHNESS = 0.6

const FRAGMENT = `
varying vec3 hewAt;
uniform int hewMirrorCount;
uniform sampler2D hewMirrorTex;
uniform vec4 hewMirrorPlane[ ${MAX_MIRRORS} ];
uniform mat4 hewMirrorMatrix[ ${MAX_MIRRORS} ];
uniform vec4 hewMirrorTile[ ${MAX_MIRRORS} ];
uniform float hewMirrorTaps;
uniform float hewMirrorSlack;
uniform float hewMirrorSoft;
// The model in the mirror this face lies in: color, and how much of the view
// there is model (the rest shows the environment).
vec4 hewMirror( vec3 worldNormal, float roughness ) {
	for ( int i = 0; i < ${MAX_MIRRORS}; i ++ ) {
		if ( i >= hewMirrorCount ) break;
		vec4 plane = hewMirrorPlane[ i ];
		if ( dot( worldNormal, plane.xyz ) < 0.9998 || abs( dot( hewAt, plane.xyz ) + plane.w ) > hewMirrorSlack ) continue;
		vec4 p = hewMirrorMatrix[ i ] * vec4( hewAt, 1.0 );
		vec2 uv = p.xy / p.w;
		vec4 tile = hewMirrorTile[ i ];
		vec2 inset = 0.5 / ( vec2( textureSize( hewMirrorTex, 0 ) ) * tile.zw );
		// The picture blurs with roughness, over a spiral of points turned
		// by a different angle at each pixel.
		// Never finer than the picture itself.
		float spread = max( roughness * roughness * 0.16, hewMirrorSoft );
		float turn = 6.2832 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		vec4 sum = vec4( 0.0 );
		float taps = spread < 0.0004 ? 1.0 : hewMirrorTaps;
		for ( float t = 0.0; t < 24.0; t += 1.0 ) {
			if ( t >= taps ) break;
			float r = taps < 1.5 ? 0.0 : sqrt( ( t + 0.5 ) / taps ) * spread;
			float a = turn + t * 2.3999632;
			vec2 q = clamp( uv + r * vec2( cos( a ), sin( a ) ), inset, 1.0 - inset );
			sum += texture2D( hewMirrorTex, tile.xy + q * tile.zw );
		}
		sum /= taps;
		return vec4( sum.rgb / max( sum.a, 1e-4 ), sum.a * ( 1.0 - smoothstep( 0.35, ${MIRROR_MAX_ROUGHNESS.toFixed(2)}, roughness ) ) );
	}
	return vec4( 0.0 );
}
`

function replaced(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`Shader source has no "${from}"`)
  return source.replace(from, to)
}

/** Adds the mirrors to a reflective material's program. */
export function addMirrors(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, look: MirrorLook): void {
  Object.assign(shader.uniforms, look)
  shader.vertexShader = replaced(
    replaced(shader.vertexShader, 'void main() {', 'varying vec3 hewAt;\nvoid main() {'),
    '#include <project_vertex>',
    `#include <project_vertex>
	vec4 hewAtPoint = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		hewAtPoint = instanceMatrix * hewAtPoint;
	#endif
	hewAt = ( modelMatrix * hewAtPoint ).xyz;`,
  )
  shader.fragmentShader = replaced(
    replaced(shader.fragmentShader, 'void main() {', `${FRAGMENT}void main() {`),
    '#include <lights_fragment_maps>',
    `#include <lights_fragment_maps>
	#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
		if ( hewMirrorCount > 0 ) {
			vec4 hewSeen = hewMirror( inverseTransformDirection( geometryNormal, viewMatrix ), material.roughness );
			radiance = mix( radiance, hewSeen.rgb, hewSeen.a );
		}
	#endif`,
  )
}
