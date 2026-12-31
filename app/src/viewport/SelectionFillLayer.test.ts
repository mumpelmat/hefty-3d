import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  NO_SELECTION_FILLS, SELECTION_FILL_MAX_PARTS, SELECTION_FILL_MAX_VERTICES, SelectionFillLayer, type SelectionFillSource,
} from './SelectionFillLayer'
import { FACE_CUE_TINT_OPACITY } from './FaceCueLayer'
import { DEPTH_BIAS } from './depthPolicy'

const TRI = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
const ORANGE = 0xffaa00
const RED = 0xcc3333

function meshOf(vertices: number, at = 0): THREE.Mesh {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3))
  const mesh = new THREE.Mesh(g)
  mesh.position.set(at, 0, 0)
  return mesh
}

function source(over: Partial<SelectionFillSource> = {}): SelectionFillSource {
  return {
    objectFaces: () => null,
    placementFaces: () => null,
    clipPlanes: () => [],
    color: () => ORANGE,
    plainColor: ORANGE,
    ...over,
  }
}

const meshes = (layer: SelectionFillLayer): THREE.Mesh[] => layer.group.children as THREE.Mesh[]

describe('SelectionFillLayer', () => {
  it("draws an object's own geometry where the object is, light, unpickable, behind its edges", () => {
    const layer = new SelectionFillLayer()
    const solid = meshOf(3, 7)
    layer.set({ ...NO_SELECTION_FILLS, objects: [1n] })
    layer.sync(source({ objectFaces: () => solid }))
    const [tint] = meshes(layer)
    expect(tint.geometry).toBe(solid.geometry)
    expect(tint.matrix.elements[12]).toBe(7)
    const mat = tint.material as THREE.MeshBasicMaterial
    expect(mat.opacity).toBe(FACE_CUE_TINT_OPACITY)
    expect(mat.depthWrite).toBe(false)
    expect(DEPTH_BIAS.SELECTION_FILL).toBeLessThan(DEPTH_BIAS.FACE)
    expect(mat.polygonOffsetFactor).toBe(DEPTH_BIAS.SELECTION_FILL)
    const hits: THREE.Intersection[] = []
    tint.raycast(new THREE.Raycaster(), hits)
    expect(hits).toEqual([])
  })

  it('follows what is drawn: gone while the object is hidden, back when it shows', () => {
    const layer = new SelectionFillLayer()
    let shown: THREE.Mesh | null = meshOf(3)
    const src = source({ objectFaces: () => shown })
    layer.set({ ...NO_SELECTION_FILLS, objects: [1n] })
    layer.sync(src)
    expect(layer.partCount).toBe(1)
    const back = shown
    shown = null
    layer.sync(src)
    expect(layer.partCount).toBe(0)
    shown = back
    layer.sync(src)
    expect(layer.partCount).toBe(1)
  })

  it('tints a locked thing in its own color', () => {
    const layer = new SelectionFillLayer()
    layer.set({ ...NO_SELECTION_FILLS, objects: [1n, 2n] })
    layer.sync(source({ objectFaces: () => meshOf(3), color: (_kind, id) => (id === 2n ? RED : ORANGE) }))
    expect(meshes(layer).map((m) => (m.material as THREE.MeshBasicMaterial).color.getHex())).toEqual([ORANGE, RED])
  })

  it('shares one geometry between the placements of a component and frees it when deselected', () => {
    const layer = new SelectionFillLayer()
    const part = { positions: TRI, indices: new Uint32Array([0, 1, 2]), matrixWorld: new THREE.Matrix4() }
    const src = source({ placementFaces: () => [part] })
    layer.set({ ...NO_SELECTION_FILLS, instances: [1n, 2n] })
    layer.sync(src)
    const [a, b] = meshes(layer)
    expect(a.geometry).toBe(b.geometry)
    let disposed = 0
    a.geometry.addEventListener('dispose', () => { disposed++ })
    layer.sync(src)
    expect(meshes(layer)[0].geometry).toBe(a.geometry)
    expect(disposed).toBe(0)
    layer.set(NO_SELECTION_FILLS)
    layer.sync(src)
    expect(layer.partCount).toBe(0)
    expect(disposed).toBe(1)
  })

  it('asks only for the selected members of the placement being edited', () => {
    const layer = new SelectionFillLayer()
    const asked: [bigint, bigint | undefined][] = []
    layer.set({ ...NO_SELECTION_FILLS, members: { instance: 5n, ids: [8n] } })
    layer.sync(source({ placementFaces: (i, m) => { asked.push([i, m]); return [] } }))
    expect(asked).toEqual([[5n, 8n]])
  })

  it('draws loose triangles in the plain color', () => {
    const layer = new SelectionFillLayer()
    layer.set({ ...NO_SELECTION_FILLS, triangles: [TRI, new Float32Array()] })
    layer.sync(source())
    expect(layer.partCount).toBe(1)
  })

  it('keeps the edges only for a selection that is too large', () => {
    const layer = new SelectionFillLayer()
    layer.set({ ...NO_SELECTION_FILLS, objects: [1n, 2n] })
    layer.sync(source({ objectFaces: () => meshOf(SELECTION_FILL_MAX_VERTICES / 2 + 1) }))
    expect(layer.partCount).toBe(0)
    const many = Array.from({ length: SELECTION_FILL_MAX_PARTS + 1 }, (_, i) => BigInt(i))
    layer.set({ ...NO_SELECTION_FILLS, objects: many })
    layer.sync(source({ objectFaces: () => meshOf(3) }))
    expect(layer.partCount).toBe(0)
  })

  it('takes over the section cuts', () => {
    const layer = new SelectionFillLayer()
    const plane = new THREE.Plane()
    let clips = [plane]
    const src = source({ objectFaces: () => meshOf(3), clipPlanes: () => clips })
    layer.set({ ...NO_SELECTION_FILLS, objects: [1n] })
    layer.sync(src)
    const mat = meshes(layer)[0].material as THREE.MeshBasicMaterial
    expect(mat.clippingPlanes).toEqual([plane])
    clips = []
    layer.sync(src)
    expect(mat.clippingPlanes).toBeNull()
  })
})
