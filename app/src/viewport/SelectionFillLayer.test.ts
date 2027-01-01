import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SELECTION_FILL_MAX_PARTS, SELECTION_FILL_MAX_VERTICES, SelectionFillLayer } from './SelectionFillLayer'
import { FACE_CUE_TINT_OPACITY } from './FaceCueLayer'
import { DEPTH_BIAS } from './depthPolicy'

const TRI = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
const ORANGE = 0xffaa00

const meshes = (layer: SelectionFillLayer): THREE.Mesh[] => layer.group.children as THREE.Mesh[]

describe('SelectionFillLayer', () => {
  it('draws a face light, unpickable, in front of the face and behind its edges', () => {
    const layer = new SelectionFillLayer(ORANGE)
    layer.set([TRI, new Float32Array()])
    expect(layer.partCount).toBe(1)
    const [tint] = meshes(layer)
    const mat = tint.material as THREE.MeshBasicMaterial
    expect(mat.color.getHex()).toBe(ORANGE)
    expect(mat.opacity).toBe(FACE_CUE_TINT_OPACITY)
    expect(mat.depthWrite).toBe(false)
    expect(DEPTH_BIAS.SELECTION_FILL).toBeLessThan(DEPTH_BIAS.FACE)
    expect(mat.polygonOffsetFactor).toBe(DEPTH_BIAS.SELECTION_FILL)
    const hits: THREE.Intersection[] = []
    tint.raycast(new THREE.Raycaster(), hits)
    expect(hits).toEqual([])
  })

  it('frees a face when it is deselected', () => {
    const layer = new SelectionFillLayer(ORANGE)
    layer.set([TRI])
    let disposed = 0
    meshes(layer)[0].geometry.addEventListener('dispose', () => { disposed++ })
    layer.set([])
    expect(layer.partCount).toBe(0)
    expect(disposed).toBe(1)
  })

  it('keeps the edges only for a selection that is too large', () => {
    const layer = new SelectionFillLayer(ORANGE)
    layer.set([new Float32Array((SELECTION_FILL_MAX_VERTICES + 1) * 3)])
    expect(layer.partCount).toBe(0)
    layer.set(Array.from({ length: SELECTION_FILL_MAX_PARTS + 1 }, () => TRI))
    expect(layer.partCount).toBe(0)
  })

  it('takes over the section cuts', () => {
    const layer = new SelectionFillLayer(ORANGE)
    const plane = new THREE.Plane()
    layer.set([TRI])
    layer.sync([plane])
    const mat = meshes(layer)[0].material as THREE.MeshBasicMaterial
    expect(mat.clippingPlanes).toEqual([plane])
    layer.sync([])
    expect(mat.clippingPlanes).toBeNull()
  })
})
