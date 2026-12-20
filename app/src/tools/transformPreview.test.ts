import { describe, it, expect, vi } from 'vitest'
import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import {
  buildEdgeOverlay,
  buildInstanceMemberPreviewClone,
  buildInstancePreviewClone,
  buildMultiPreviewClone,
  buildPreviewClone,
  buildSketchPreviewClone,
  buildSweptPrismPreview,
  clearPreview,
  isSessionGhost,
  markSessionGhost,
} from './transformPreview'
import { buildMeshPreview } from './meshPreview'

/** Count vertices/triangles across all THREE.Mesh instances in an Object3D. */
function meshTriangleCount(obj: THREE.Object3D): number {
  let triangles = 0
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const pos = child.geometry.getAttribute('position')
      const indexCount = child.geometry.getIndex()?.count ?? pos.count
      triangles += indexCount / 3
    }
  })
  return triangles
}

describe('buildSweptPrismPreview', () => {
  it('builds a 12-triangle prism for a unit square swept by +1 along Z', () => {
    // Unit square in the XY plane, no duplicate closing vertex.
    const boundary = new Float32Array([
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
      0, 1, 0,
    ])
    const result = buildSweptPrismPreview(boundary, [0, 0, 1], 1)
    expect(result).not.toBeNull()
    // 2 caps x 2 tris + 4 walls x 2 tris = 12 tris
    expect(meshTriangleCount(result!)).toBe(12)
  })

  it('triangulates a non-convex L-shaped polygon without throwing', () => {
    // L-shape (6 vertices), in the XY plane, swept along +Z.
    const boundary = new Float32Array([
      0, 0, 0,
      2, 0, 0,
      2, 1, 0,
      1, 1, 0,
      1, 2, 0,
      0, 2, 0,
    ])
    let result: THREE.Object3D | null = null
    expect(() => {
      result = buildSweptPrismPreview(boundary, [0, 0, 1], 0.5)
    }).not.toThrow()
    expect(result).not.toBeNull()
    // 6-sided loop: cap triangulation yields 4 tris/cap (n-2), plus 6 walls x 2 tris.
    expect(meshTriangleCount(result!)).toBe(4 * 2 + 6 * 2)
  })

  it('returns null when distance is ~0', () => {
    const boundary = new Float32Array([
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
      0, 1, 0,
    ])
    expect(buildSweptPrismPreview(boundary, [0, 0, 1], 0)).toBeNull()
    expect(buildSweptPrismPreview(boundary, [0, 0, 1], 1e-9)).toBeNull()
  })

  it('returns null for a boundary with fewer than 3 vertices', () => {
    const boundary = new Float32Array([0, 0, 0, 1, 0, 0])
    expect(buildSweptPrismPreview(boundary, [0, 0, 1], 1)).toBeNull()
  })

  it('returns null for an empty boundary', () => {
    expect(buildSweptPrismPreview(new Float32Array([]), [0, 0, 1], 1)).toBeNull()
  })

  it('tints additive (distance > 0) and cut (distance < 0) sweeps differently', () => {
    const boundary = new Float32Array([
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
      0, 1, 0,
    ])
    const addPrism = buildSweptPrismPreview(boundary, [0, 0, 1], 1) as THREE.Mesh
    const cutPrism = buildSweptPrismPreview(boundary, [0, 0, 1], -1) as THREE.Mesh
    const addColor = (addPrism.material as THREE.MeshBasicMaterial).color.getHex()
    const cutColor = (cutPrism.material as THREE.MeshBasicMaterial).color.getHex()
    expect(addColor).not.toBe(cutColor)
  })
})

describe('buildPreviewClone — drag ghosts are never section-clipped', () => {
  it('strips clippingPlanes from the faded clone material so the ghost is not frozen at the grab-time cut', () => {
    // A live object whose material carries an active section clip.
    const objectsGroup = new THREE.Group()
    const sub = new THREE.Group()
    sub.name = 'Object_5'
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    const mat = new THREE.MeshBasicMaterial()
    mat.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)]
    sub.add(new THREE.Mesh(geo, mat))
    objectsGroup.add(sub)

    const clone = buildPreviewClone(objectsGroup, 5n)
    expect(clone).not.toBeNull()
    let cloneMat: THREE.Material | undefined
    clone!.traverse((c) => {
      if (c instanceof THREE.Mesh) cloneMat = c.material as THREE.Material
    })
    expect(cloneMat).toBeDefined()
    // Overlay-like: the ghost must not clip (a clone would otherwise freeze
    // the grab-time plane snapshot).
    expect(cloneMat!.clippingPlanes).toBeNull()
    // The live source material is untouched.
    expect(mat.clippingPlanes).toHaveLength(1)
  })
})

describe('every preview builder marks its root as session geometry (the sibling preview mirror reads the mark)', () => {
  function objectsGroupWith(id: bigint): THREE.Group {
    const objectsGroup = new THREE.Group()
    const sub = new THREE.Group()
    sub.name = `Object_${id}`
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    sub.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()))
    objectsGroup.add(sub)
    return objectsGroup
  }
  function instanceGroup(instanceId: bigint, memberId: bigint): THREE.Group {
    const g = new THREE.Group()
    g.matrixAutoUpdate = false
    g.matrix.makeTranslation(3, 0, 0)
    const face = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
    face.name = `InstanceFace_${instanceId}_${memberId}_0`
    g.add(face)
    return g
  }

  it('markSessionGhost / isSessionGhost round-trip on the root only', () => {
    const root = new THREE.Group()
    const child = new THREE.Mesh()
    root.add(child)
    expect(isSessionGhost(root)).toBe(false)
    expect(markSessionGhost(root)).toBe(root)
    expect(isSessionGhost(root)).toBe(true)
    expect(isSessionGhost(child)).toBe(false)
  })

  it('buildPreviewClone (Move/Rotate/Scale on a world object)', () => {
    const clone = buildPreviewClone(objectsGroupWith(5n), 5n)
    expect(clone).not.toBeNull()
    expect(isSessionGhost(clone!)).toBe(true)
  })

  it('buildMultiPreviewClone (a group’s leaves)', () => {
    const clone = buildMultiPreviewClone(objectsGroupWith(5n), [5n], [instanceGroup(9n, 1n)])
    expect(clone).not.toBeNull()
    expect(isSessionGhost(clone!)).toBe(true)
  })

  it('buildInstancePreviewClone (a component instance)', () => {
    const clone = buildInstancePreviewClone(instanceGroup(9n, 1n))
    expect(clone).not.toBeNull()
    expect(isSessionGhost(clone!)).toBe(true)
  })

  it('buildInstanceMemberPreviewClone (one member through its instance)', () => {
    const clone = buildInstanceMemberPreviewClone(instanceGroup(9n, 1n), 9n, 1n)
    expect(clone).not.toBeNull()
    expect(isSessionGhost(clone!)).toBe(true)
  })

  it('buildSketchPreviewClone (a sketch’s line work)', () => {
    const clone = buildSketchPreviewClone([0, 0, 0, 1, 0, 0])
    expect(clone).not.toBeNull()
    expect(isSessionGhost(clone!)).toBe(true)
  })

  it('buildSweptPrismPreview (Push/Pull)', () => {
    const prism = buildSweptPrismPreview([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], [0, 0, 1], 1)
    expect(prism).not.toBeNull()
    expect(isSessionGhost(prism!)).toBe(true)
  })
})

/** The contour of a prism ghost: its line segments, as order-free strings. */
function contourOf(obj: THREE.Object3D): THREE.LineSegments {
  const found = obj.children.find((c) => c.name === 'GhostContour')
  if (!(found instanceof THREE.LineSegments)) throw new Error('no contour')
  return found
}
const segmentCount = (l: THREE.LineSegments): number => l.geometry.getAttribute('position').count / 2

describe('ghost contours: the shape being edited stays readable through its tint', () => {
  const square = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]

  it('a pushed rectangle shows all 12 edges of the box it will make', () => {
    const prism = buildSweptPrismPreview(square, [0, 0, 1], 1, undefined, 0x101010)!
    const contour = contourOf(prism)
    expect(segmentCount(contour)).toBe(4 + 4 + 4)
    const mat = contour.material as THREE.LineBasicMaterial
    expect(mat.color.getHex()).toBe(0x101010)
    expect(mat.opacity).toBe(1)
    // Drawn over the prism's own faces.
    expect(contour.renderOrder).toBeGreaterThan(prism.renderOrder)
  })

  it('an L shape gets a side edge at each of its 6 corners', () => {
    const l = [0, 0, 0, 2, 0, 0, 2, 1, 0, 1, 1, 0, 1, 2, 0, 0, 2, 0]
    expect(segmentCount(contourOf(buildSweptPrismPreview(l, [0, 0, 1], 0.5)!))).toBe(6 + 6 + 6)
  })

  it('a point in the middle of a side gets no side edge', () => {
    const five = [0, 0, 0, 0.5, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]
    expect(segmentCount(contourOf(buildSweptPrismPreview(five, [0, 0, 1], 1)!))).toBe(5 + 5 + 4)
  })

  it('a pushed circle shows its two rims and no facet seams', () => {
    const n = 24
    const circle: number[] = []
    for (let i = 0; i < n; i++) circle.push(Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n), 0)
    expect(segmentCount(contourOf(buildSweptPrismPreview(circle, [0, 0, 1], 1)!))).toBe(n + n)
  })

  it('the prism faces are shaded and keep the tint', () => {
    const prism = buildSweptPrismPreview(square, [0, 0, 1], 1, 0x3d7fe6) as THREE.Mesh
    const mat = prism.material as THREE.MeshLambertMaterial
    expect(mat).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(mat.color.getHex()).toBe(0x3d7fe6)
  })

  function liveObject(id: bigint): { objectsGroup: THREE.Group; face: THREE.Mesh; edges: THREE.LineSegments } {
    const objectsGroup = new THREE.Group()
    const sub = new THREE.Group()
    sub.name = `Object_${id}`
    const face = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial())
    const edgeGeo = new THREE.BufferGeometry()
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3))
    const edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x1a1a1a }))
    sub.add(face, edges)
    objectsGroup.add(sub)
    return { objectsGroup, face, edges }
  }

  it('a Move ghost fades its faces but keeps its edges at full strength, drawn after the faces', () => {
    const { objectsGroup } = liveObject(5n)
    const clone = buildPreviewClone(objectsGroup, 5n)!
    let face: THREE.Mesh | undefined
    let edges: THREE.LineSegments | undefined
    clone.traverse((c) => {
      if (c instanceof THREE.LineSegments) edges = c
      else if (c instanceof THREE.Mesh) face = c
    })
    expect((face!.material as THREE.Material).opacity).toBe(0.5)
    const edgeMat = edges!.material as THREE.Material
    expect(edgeMat.opacity).toBe(1)
    expect(edgeMat.transparent).toBe(true)
    expect(edges!.renderOrder).toBeGreaterThan(face!.renderOrder)
  })

  it('fat lines (LineSegments2, a Mesh in three.js) count as edges, not faces', () => {
    const g = new THREE.Group()
    g.matrixAutoUpdate = false
    const fat = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color: 0x2266cc }))
    fat.name = 'InstanceEdge_9_1_0'
    g.add(fat)
    const clone = buildInstancePreviewClone(g)!
    let cloned: LineSegments2 | undefined
    clone.traverse((c) => {
      if ((c as { isLineSegments2?: boolean }).isLineSegments2 === true) cloned = c as LineSegments2
    })
    expect((cloned!.material as THREE.Material).opacity).toBe(1)
  })

  it('the edited object’s own edges are redrawn above the ghost, sharing the live geometry', () => {
    const { objectsGroup, edges } = liveObject(7n)
    const overlay = buildEdgeOverlay(objectsGroup, 7n)!
    expect(overlay.children).toHaveLength(1)
    const copy = overlay.children[0] as THREE.LineSegments
    expect(copy.geometry).toBe(edges.geometry)
    expect(copy.material).not.toBe(edges.material)
    expect((copy.material as THREE.LineBasicMaterial).color.getHex()).toBe(0x1a1a1a)
    // Depth-tested: an edge the object hides stays hidden.
    expect((copy.material as THREE.Material).depthTest).toBe(true)
    expect(copy.renderOrder).toBeGreaterThan(997)
    expect(isSessionGhost(overlay)).toBe(false)

    // Clearing the preview never disposes the live object's geometry.
    const preview = new THREE.Group()
    preview.add(overlay)
    const dispose = vi.spyOn(edges.geometry, 'dispose')
    clearPreview(preview)
    expect(dispose).not.toHaveBeenCalled()
  })

  it('a component member’s edges are redrawn through its placement', () => {
    const instance = new THREE.Group()
    instance.position.set(5, 0, 0)
    const edgeGeo = new THREE.BufferGeometry()
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3))
    const member = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial())
    member.name = 'InstanceEdge_9_3_0'
    const other = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial())
    other.name = 'InstanceEdge_9_4_0'
    instance.add(member, other)
    const overlay = buildEdgeOverlay(null, 3n, { id: 9n, group: instance })!
    expect(overlay.children).toHaveLength(1)
    const at = new THREE.Vector3().setFromMatrixPosition((overlay.children[0] as THREE.LineSegments).matrix)
    expect(at.x).toBe(5)
  })

  it('nothing to redraw: hidden edges, an unknown object', () => {
    const { objectsGroup, edges } = liveObject(7n)
    expect(buildEdgeOverlay(objectsGroup, 8n)).toBeNull()
    edges.visible = false
    expect(buildEdgeOverlay(objectsGroup, 7n)).toBeNull()
  })

  it('a kernel preview (Revolve, Deform …) draws its edges in the contour color', () => {
    const mesh = {
      positions: () => new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: () => new Float32Array(0),
      indices: () => new Uint32Array([0, 1, 2]),
      edge_positions: () => new Float32Array([0, 0, 0, 1, 0, 0]),
      free: () => {},
    }
    const ghost = buildMeshPreview(mesh, 0xee8800, 0x101010)!
    const lines = ghost.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments
    expect((lines.material as THREE.LineBasicMaterial).color.getHex()).toBe(0x101010)
    expect((lines.material as THREE.Material).opacity).toBe(1)
  })
})
