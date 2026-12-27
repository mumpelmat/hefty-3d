/**
 * clayView — the clay view (View ▸ Clay Model): every face in one matt light
 * tone, so form and light read without colours, pictures or gloss. How a
 * face takes the tone is `faceLook.ts`; this says which faces do.
 */
import * as THREE from 'three'
import { followFaceLook, ownLook, plainFaceLook, type FaceLook } from './faceLook'

/** What the clay view does with see-through materials: `all` makes them
 *  opaque clay too, `opaque_only` leaves them as they are. */
export type ClayView = 'all' | 'opaque_only'

/** The tone of the clay. */
export const CLAY_COLOR = 0xe6e1d9

const CLAY_LINEAR = new THREE.Color(CLAY_COLOR)

/** Prepares a face material for the clay view, which starts off, and for the
 *  style `look` follows. */
export function makeClayable(m: THREE.MeshPhongMaterial | THREE.MeshStandardMaterial, look: FaceLook = plainFaceLook()): void {
  followFaceLook(m, look, CLAY_LINEAR)
}

/** Whether `m` is drawn as clay under `view`. */
export function drawnAsClay(m: THREE.Material, view: ClayView | null): boolean {
  if (view === null || ownLook(m) === undefined) return false
  return view === 'all' || ((m.userData.baseOpacity as number | undefined) ?? 1) >= 1
}

/** Turns the clay of a prepared material on or off. */
export function setClay(m: THREE.Material, on: boolean): void {
  const own = ownLook(m)
  if (own !== undefined) own.hewClay.value = on ? 1 : 0
}
