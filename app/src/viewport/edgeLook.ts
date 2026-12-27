/**
 * edgeLook — a style that colors edges by the axis they run along. Like
 * `faceLook.ts` it is done in the shader through uniforms every edge
 * material shares: the color of an edge stays the one the renderer set, so
 * selection keeps its orange, and only an edge in the plain color takes its
 * axis's.
 */
/* oxlint-disable lingui/no-unlocalized-strings -- shader source */
import * as THREE from 'three'
import type { StyleSettings } from '../styles/styleSettings'

export interface EdgeLook {
  hewByAxis: { value: number }
  /** The plain color, by which an edge that is not picked out is known. */
  hewPlain: { value: THREE.Color }
  hewAlongX: { value: THREE.Color }
  hewAlongY: { value: THREE.Color }
  hewAlongZ: { value: THREE.Color }
  /** As in `faceLook.ts`. */
  hewLimit: { value: THREE.Vector4 }
  hewLimitScale: { value: number }
}

/** Deep tones of the axes' red, green and blue: an edge is thin. */
const ALONG = { x: new THREE.Color(0.62, 0.03, 0.03), y: new THREE.Color(0.02, 0.32, 0.06), z: new THREE.Color(0.03, 0.12, 0.62) }

export function edgeLook(): EdgeLook {
  return {
    hewByAxis: { value: 0 },
    hewPlain: { value: new THREE.Color(0) },
    hewAlongX: { value: ALONG.x.clone() },
    hewAlongY: { value: ALONG.y.clone() },
    hewAlongZ: { value: ALONG.z.clone() },
    hewLimit: { value: new THREE.Vector4() },
    hewLimitScale: { value: 0 },
  }
}

export function setEdgeLook(look: EdgeLook, edges: StyleSettings['edges'] | null, axes: StyleSettings['axes'] | null = null): void {
  for (const [k, u] of [['x', look.hewAlongX], ['y', look.hewAlongY], ['z', look.hewAlongZ]] as const) {
    const own = axes?.[k] ?? null
    if (own === null) u.value.copy(ALONG[k])
    else u.value.set(own)
  }
  look.hewByAxis.value = edges?.byAxis === true ? 1 : 0
  if (edges !== null) look.hewPlain.value.set(edges.color)
}

function replaced(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`Shader source has no "${from}"`)
  return source.replace(from, to)
}

/** `m`, following `look`. A shader change of its own is kept. */
export function axisEdges(m: THREE.LineBasicMaterial, look: EdgeLook): THREE.LineBasicMaterial {
  const own = m.onBeforeCompile
  const ownKey = m.customProgramCacheKey()
  m.onBeforeCompile = (shader, renderer) => {
    own.call(m, shader, renderer)
    Object.assign(shader.uniforms, look)
    shader.vertexShader = replaced(
      replaced(shader.vertexShader, 'void main() {', 'varying vec3 hewWorld;\nvoid main() {'),
      '#include <project_vertex>',
      '#include <project_vertex>\nhewWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    )
    shader.fragmentShader = replaced(
      shader.fragmentShader,
      '#include <premultiplied_alpha_fragment>',
      '#include <premultiplied_alpha_fragment>\nif ( hewLimitScale > 0.0 ) gl_FragColor *= 1.0 - smoothstep( 0.75, 1.0, ( dot( hewWorld, hewLimit.xyz ) + hewLimit.w ) * hewLimitScale );',
    )
    // Along a line the world position changes in the line's own direction,
    // whichever way the pixel's derivative is taken.
    shader.fragmentShader = replaced(
      replaced(shader.fragmentShader, 'void main() {', 'varying vec3 hewWorld;\nuniform float hewByAxis;\nuniform vec3 hewPlain;\nuniform vec3 hewAlongX;\nuniform vec3 hewAlongY;\nuniform vec3 hewAlongZ;\nuniform vec4 hewLimit;\nuniform float hewLimitScale;\nvoid main() {'),
      '#include <color_fragment>',
      `#include <color_fragment>
      if ( hewByAxis > 0.5 && distance( diffuse, hewPlain ) < 0.004 ) {
        vec3 dx = dFdx( hewWorld ), dy = dFdy( hewWorld );
        vec3 way = dot( dx, dx ) > dot( dy, dy ) ? dx : dy;
        way = abs( way / max( length( way ), 1e-12 ) );
        if ( way.x > 0.9995 ) diffuseColor.rgb = hewAlongX;
        else if ( way.y > 0.9995 ) diffuseColor.rgb = hewAlongY;
        else if ( way.z > 0.9995 ) diffuseColor.rgb = hewAlongZ;
      }`,
    )
  }
  m.customProgramCacheKey = () => `${ownKey}|hew_axis_edges`
  return m
}
