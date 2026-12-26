/**
 * clayView — the clay view (View ▸ Clay Model): every face in one matt light
 * tone, so form and light read without colours, pictures or gloss.
 *
 * It is done in the face shader and not on the materials. A material keeps
 * its colour, picture and opacity, which the exports and the palette read, and
 * one uniform of its own says how much of them shows.
 */
import * as THREE from 'three'

/** What the clay view does with see-through materials: `all` makes them
 *  opaque clay too, `opaque_only` leaves them as they are. */
export type ClayView = 'all' | 'opaque_only'

/** The tone of the clay. */
export const CLAY_COLOR = 0xe6e1d9

const CLAY_LINEAR = new THREE.Color(CLAY_COLOR)

/** Prepares a face material for the clay view, which starts off. */
export function makeClayable(m: THREE.MeshPhongMaterial): void {
  const amount = { value: 0 }
  m.userData.clay = amount
  m.onBeforeCompile = (shader) => {
    shader.uniforms.hewClay = amount
    shader.uniforms.hewClayColor = { value: CLAY_LINEAR }
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float hewClay;\nuniform vec3 hewClayColor;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix( diffuseColor.rgb, hewClayColor, hewClay );')
      // A normal map's relief is part of the picture, not of the form.
      .replace(
        '#include <normal_fragment_maps>',
        'vec3 hewFormNormal = normal;\n#include <normal_fragment_maps>\nnormal = normalize( mix( normal, hewFormNormal, hewClay ) );',
      )
      .replace('#include <lights_phong_fragment>', '#include <lights_phong_fragment>\nmaterial.specularColor *= 1.0 - hewClay;')
  }
  m.customProgramCacheKey = () => 'hew_clayable'
}

/** Whether `m` is drawn as clay under `view`. */
export function drawnAsClay(m: THREE.Material, view: ClayView | null): boolean {
  if (view === null || m.userData.clay === undefined) return false
  return view === 'all' || ((m.userData.baseOpacity as number | undefined) ?? 1) >= 1
}

/** Turns the clay of a prepared material on or off. */
export function setClay(m: THREE.Material, on: boolean): void {
  const amount = m.userData.clay as { value: number } | undefined
  if (amount !== undefined) amount.value = on ? 1 : 0
}
