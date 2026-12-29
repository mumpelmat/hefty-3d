/**
 * faceLook — how faces are colored by the clay view and by a style.
 *
 * It is done in the face shader and not on the materials. A material keeps
 * its color, picture and opacity, which the exports and the palette read.
 * What a whole model shares (the style's colors, how much light shapes a
 * face) is one set of uniforms every face material points at, so changing it
 * costs one write whatever the size of the model. What differs from face to
 * face (is it covered, is it clay, its tag's color) are three uniforms of
 * the material's own.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'
import type { StyleSettings } from '../styles/styleSettings'

type Uniform<T> = { value: T }

/** The uniforms all face materials of one renderer share. */
export interface FaceLook {
  /** 0 a single color, 1 by axis, 2 by tag; read only on a covered face. */
  hewCoverMode: Uniform<number>
  hewFront: Uniform<THREE.Color>
  hewBack: Uniform<THREE.Color>
  /** 1 shapes a face by light, 0 shows its flat color. */
  hewShade: Uniform<number>
  /** How bright a flat color is in the shadow of the sun (`sunShadows.ts`). */
  hewShadowTone: Uniform<number>
  /** 1 keeps a material's color, 0 makes it gray. */
  hewSaturation: Uniform<number>
  /** 1 while the line pass draws: a face then erases what lies behind it
   *  and leaves no color (`linePass.ts`). */
  hewMask: Uniform<number>
  /** In a reflection: a mirror's plane, and one over how far it sees; what
   *  is near that limit fades (`sceneReflections.ts`). 0 shows all. */
  hewLimit: Uniform<THREE.Vector4>
  hewLimitScale: Uniform<number>
  /** The color of a face across each axis. */
  hewAxisX: Uniform<THREE.Color>
  hewAxisY: Uniform<THREE.Color>
  hewAxisZ: Uniform<THREE.Color>
  /** What a dimmed face goes toward: the color behind the model. */
  hewBackdrop: Uniform<THREE.Color>
}

/** A look that changes nothing. */
export function plainFaceLook(): FaceLook {
  return {
    hewCoverMode: { value: 0 },
    hewFront: { value: new THREE.Color(0xffffff) },
    hewBack: { value: new THREE.Color(0xffffff) },
    hewShade: { value: 1 },
    hewShadowTone: { value: 1 },
    hewSaturation: { value: 1 },
    hewMask: { value: 0 },
    hewLimit: { value: new THREE.Vector4() },
    hewLimitScale: { value: 0 },
    hewAxisX: { value: new THREE.Color(AXIS_FACE_COLORS.x) },
    hewAxisY: { value: new THREE.Color(AXIS_FACE_COLORS.y) },
    hewAxisZ: { value: new THREE.Color(AXIS_FACE_COLORS.z) },
    hewBackdrop: { value: new THREE.Color(0xffffff) },
  }
}

/** The colors faces take by the axis they face, light enough to shade. */
export const AXIS_FACE_COLORS = { x: 0xe07a6e, y: 0x74b57e, z: 0x6f9fe0 } as const

/** Writes a style's face settings into `look`; null is the plain look. With
 *  axes in colors of the style's own, a face takes a light tone of them. */
export function setFaceLook(look: FaceLook, faces: StyleSettings['faces'] | null, axes: StyleSettings['axes'] | null = null): void {
  const white = new THREE.Color(0xffffff)
  for (const [k, u] of [['x', look.hewAxisX], ['y', look.hewAxisY], ['z', look.hewAxisZ]] as const) {
    const own = axes?.[k] ?? null
    if (own === null) u.value.set(AXIS_FACE_COLORS[k])
    else u.value.set(own).lerp(white, 0.2)
  }
  look.hewCoverMode.value = faces?.mode === 'axis' ? 1 : faces?.mode === 'tag' ? 2 : 0
  look.hewFront.value.set(faces?.front ?? '#ffffff')
  look.hewBack.value.set(faces?.back ?? '#ffffff')
  look.hewShade.value = faces?.shade ?? 1
  look.hewSaturation.value = faces?.saturation ?? 1
}

/** The uniforms of one material (`userData.look`). */
export interface OwnLook {
  hewClay: Uniform<number>
  /** 1 when the style's color covers the material's. */
  hewCover: Uniform<number>
  hewTag: Uniform<THREE.Color>
  /** 1 on a painted back, whose front side is the back of the face. */
  hewFlip: Uniform<number>
  /** How far the face goes toward the backdrop, 0 to 1: what surrounds the
   *  thing being edited. It stays opaque and keeps its material. */
  hewDim: Uniform<number>
}

export function ownLook(m: THREE.Material): OwnLook | undefined {
  return m.userData.look as OwnLook | undefined
}

const UNIFORMS = `
uniform float hewClay;
uniform vec3 hewClayColor;
uniform float hewCover;
uniform vec3 hewTag;
uniform float hewFlip;
uniform float hewDim;
uniform vec3 hewBackdrop;
uniform float hewCoverMode;
uniform vec3 hewFront;
uniform vec3 hewBack;
uniform float hewShade;
uniform float hewShadowTone;
uniform float hewSaturation;
uniform float hewMask;
uniform vec3 hewAxisX;
uniform vec3 hewAxisY;
uniform vec3 hewAxisZ;
varying vec3 hewTagV;
varying vec3 hewSpot;
uniform vec4 hewLimit;
uniform float hewLimitScale;
#include <shadowmask_pars_fragment>
`

/** After the normal is known and before the light is worked out: the color
 *  that is lit. A normal map's relief is part of the picture, not of the
 *  form, so it goes where the picture goes. */
const COLOR = `
	float hewCovered = max( hewClay, hewCover );
	normal = normalize( mix( normal, hewFormNormal, hewCovered ) );
	diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), diffuseColor.rgb, hewSaturation );
	if ( hewCover > 0.5 ) {
		bool hewIsFront = gl_FrontFacing != ( hewFlip > 0.5 );
		vec3 hewColor = hewIsFront ? hewFront : hewBack;
		if ( hewCoverMode > 1.5 ) {
			hewColor = dot( hewTagV, vec3( 1.0 ) ) > 0.0 ? hewTagV : hewTag;
		} else if ( hewCoverMode > 0.5 ) {
			vec3 hewW = abs( inverseTransformDirection( normal, viewMatrix ) );
			hewW = pow( hewW, vec3( 6.0 ) );
			hewColor = ( hewAxisX * hewW.x + hewAxisY * hewW.y + hewAxisZ * hewW.z ) / ( hewW.x + hewW.y + hewW.z );
		}
		diffuseColor.rgb = hewColor;
	}
	diffuseColor.rgb = mix( diffuseColor.rgb, hewClayColor, hewClay );
`

/** `source` with `from` replaced, which must be there: a three upgrade that
 *  renames a chunk must not pass silently. */
function replaced(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`Shader source has no "${from}"`)
  return source.replace(from, to)
}

/** `userData` key on a live material faded because its ghost is on the way
 *  (`SceneRenderer.setLifted`): how it is drawn otherwise. */
export const RESTING_KEY = 'resting'
export interface Resting { opacity: number; transparent: boolean; depthWrite: boolean }

/** What each material was told to follow, for a clone to follow too. */
const followed = new WeakMap<THREE.Material, { look: FaceLook; clayColor: THREE.Color }>()

/** A clone of a face material that is drawn as the original is: in the clay
 *  view, in a style's colors, by its tag. three's own `clone` drops the
 *  shader change behind that, and copies `userData` by way of JSON. Not
 *  dimmed: a clone is what is being handled. */
export function cloneFaceMaterial<M extends THREE.Material>(m: M): M {
  const { look: _own, ...rest } = m.userData
  const saved = m.userData
  m.userData = {}
  const c = m.clone()
  m.userData = saved
  c.userData = { ...rest }
  const to = followed.get(m)
  const own = ownLook(m)
  if (to !== undefined && own !== undefined && (c instanceof THREE.MeshPhongMaterial || c instanceof THREE.MeshStandardMaterial)) {
    followFaceLook(c, to.look, to.clayColor)
    const mine = ownLook(c)!
    mine.hewClay.value = own.hewClay.value
    mine.hewCover.value = own.hewCover.value
    mine.hewFlip.value = own.hewFlip.value
    mine.hewTag.value.copy(own.hewTag.value)
  }
  return c
}

/** Prepares a face material to follow `look`, uncovered. A material with a
 *  shader change of its own (`ReflectiveMaterial`) keeps it. */
export function followFaceLook(
  m: THREE.MeshPhongMaterial | THREE.MeshStandardMaterial,
  look: FaceLook,
  clayColor: THREE.Color,
): void {
  const mine: OwnLook = {
    hewClay: { value: 0 },
    hewCover: { value: 0 },
    hewTag: { value: new THREE.Color(0xffffff) },
    hewFlip: { value: 0 },
    hewDim: { value: 0 },
  }
  m.userData.look = mine
  followed.set(m, { look, clayColor })
  const own = m.onBeforeCompile
  const ownKey = m.customProgramCacheKey()
  m.onBeforeCompile = (shader, renderer) => {
    own.call(m, shader, renderer)
    Object.assign(shader.uniforms, look, mine, {
      hewClayColor: { value: clayColor },
    })
    // Placements drawn together carry their tag's color each. Without the
    // attribute it reads as 0, and the material's own color counts.
    shader.vertexShader = replaced(
      replaced(
        shader.vertexShader,
        'void main() {',
        '#ifdef USE_INSTANCING\nattribute vec3 hewTagI;\n#endif\nvarying vec3 hewTagV;\nvarying vec3 hewSpot;\nvoid main() {',
      ),
      '#include <begin_vertex>',
      '#include <begin_vertex>\n#ifdef USE_INSTANCING\nhewTagV = hewTagI;\n#else\nhewTagV = vec3( 0.0 );\n#endif',
    )
    shader.vertexShader = replaced(
      shader.vertexShader,
      '#include <project_vertex>',
      `#include <project_vertex>
	vec4 hewSpotPoint = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		hewSpotPoint = instanceMatrix * hewSpotPoint;
	#endif
	hewSpot = ( modelMatrix * hewSpotPoint ).xyz;`,
    )
    let fragment = replaced(shader.fragmentShader, 'void main() {', `${UNIFORMS}void main() {`)
    fragment = replaced(
      fragment,
      '#include <normal_fragment_maps>',
      `vec3 hewFormNormal = normal;\n#include <normal_fragment_maps>\n${COLOR}`,
    )
    fragment = replaced(
      fragment,
      '#include <opaque_fragment>',
      `vec3 hewFlat = diffuseColor.rgb;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
		// A flat color shows the shadow all the same; what faces away from the
		// sun lies in its own.
		if ( hewShade < 1.0 && receiveShadow ) {
			hewFlat *= mix( hewShadowTone, 1.0, dot( normal, directionalLights[ 0 ].direction ) > 0.0 ? getShadowMask() : 0.0 );
		}
	#endif
	outgoingLight = mix( mix( hewFlat, outgoingLight, hewShade ), hewBackdrop, hewDim );
#include <opaque_fragment>`,
    )
    fragment = replaced(
      fragment,
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
	if ( hewMask > 0.5 ) gl_FragColor = vec4( 0.0 );
	if ( hewLimitScale > 0.0 ) gl_FragColor *= 1.0 - smoothstep( 0.75, 1.0, ( dot( hewSpot, hewLimit.xyz ) + hewLimit.w ) * hewLimitScale );`,
    )
    if (m instanceof THREE.MeshStandardMaterial) {
      // Fully rough and not metallic: `ReflectiveMaterial` shades that as it
      // does a plain face, and its highlight goes as below. The covered
      // share is taken here too, ahead of the block above.
      fragment = replaced(
        fragment,
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 1.0, max( hewClay, hewCover ) );\nmetalnessFactor *= 1.0 - max( hewClay, hewCover );',
      )
      fragment = fragment.replace(
        'mix( totalSpecular, hewPlainSpecular, hewPlainness )',
        'mix( totalSpecular, hewPlainSpecular * ( 1.0 - max( hewClay, hewCover ) ), hewPlainness )',
      )
    } else {
      fragment = replaced(
        fragment,
        '#include <lights_phong_fragment>',
        '#include <lights_phong_fragment>\nmaterial.specularColor *= 1.0 - hewCovered;',
      )
    }
    shader.fragmentShader = fragment
  }
  m.customProgramCacheKey = () => `${ownKey}|hew_face_look`
}
