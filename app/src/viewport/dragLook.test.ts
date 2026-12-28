import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { DragLook } from './dragLook'
import type { Lifted } from './SceneRenderer'
import { buildInstancePreviewClone, buildMultiPreviewClone, buildPreviewClone } from '../tools/transformPreview'
import { followFaceLook, ownLook, plainFaceLook } from './faceLook'

function solid(name: string, over: Partial<THREE.MeshPhongMaterialParameters> = {}): THREE.Group {
  const g = new THREE.Group()
  g.name = name
  g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhongMaterial({ color: 0xdd3322, ...over })))
  return g
}
const material = (root: THREE.Object3D): THREE.MeshPhongMaterial => {
  let found: THREE.MeshPhongMaterial | undefined
  root.traverse((o) => { if (o instanceof THREE.Mesh) found ??= o.material as THREE.MeshPhongMaterial })
  return found!
}

function setup() {
  const preview = new THREE.Group()
  const lifted: (Lifted | null)[] = []
  const look = new DragLook(preview, { setLifted: vi.fn((l: Lifted | null) => void lifted.push(l)) })
  const tool = { name: 'Move', state: 'off', currentCopyState() { return this.state } }
  return { preview, lifted, look, tool }
}

describe('DragLook', () => {
  const objects = new THREE.Group()
  objects.add(solid('Object_7'))

  it('a move draws the ghost in full and fades what it is of; its end takes that back', () => {
    const { preview, lifted, look, tool } = setup()
    const ghost = buildPreviewClone(objects, 7n)!
    expect(material(ghost)).toMatchObject({ opacity: 0.5, transparent: true })
    preview.add(ghost)
    look.sync(tool)
    expect(material(ghost)).toMatchObject({ opacity: 1, transparent: false, depthWrite: true })
    expect([...lifted[0]!.objects]).toEqual([7n])
    look.sync(tool)
    expect(lifted).toHaveLength(1)
    preview.clear()
    look.sync(tool)
    expect(lifted.at(-1)).toBeNull()
  })

  it('the copy key turns it round, both ways', () => {
    const { preview, lifted, look, tool } = setup()
    const ghost = buildPreviewClone(objects, 7n)!
    preview.add(ghost)
    look.sync(tool)
    tool.state = 'primary'
    look.sync(tool)
    expect(material(ghost)).toMatchObject({ opacity: 0.5, transparent: true, depthWrite: false })
    expect(lifted.at(-1)).toBeNull()
    tool.state = 'off'
    look.sync(tool)
    expect(material(ghost).opacity).toBe(1)
    expect([...lifted.at(-1)!.objects]).toEqual([7n])
  })

  it('names every solid and placement of a group, and leaves other tools alone', () => {
    const { preview, lifted, look, tool } = setup()
    preview.add(buildMultiPreviewClone(objects, [7n], [solid('Instance_12')])!)
    look.sync({ name: 'Flip' })
    expect(lifted).toEqual([])
    look.sync(tool)
    expect([...lifted[0]!.objects]).toEqual([7n])
    expect([...lifted[0]!.instances]).toEqual([[12n, null]])
  })

  it('a glass thing stays glass on its way', () => {
    const { preview, look, tool } = setup()
    const ghost = buildInstancePreviewClone(solid('Instance_3', { opacity: 0.3, transparent: true, depthWrite: false }))!
    preview.add(ghost)
    look.sync(tool)
    expect(material(ghost)).toMatchObject({ opacity: 0.3, transparent: true, depthWrite: false })
  })

  it('the ghost follows the style and the clay view as the original does', () => {
    const look = plainFaceLook()
    const g = solid('Object_7')
    const m = material(g)
    followFaceLook(m, look, new THREE.Color(0xffffff))
    ownLook(m)!.hewCover.value = 1
    ownLook(m)!.hewDim.value = 0.3
    const all = new THREE.Group()
    all.add(g)
    const copy = material(buildPreviewClone(all, 7n)!)
    expect(copy.customProgramCacheKey()).toBe(m.customProgramCacheKey())
    expect(ownLook(copy)!.hewCover.value).toBe(1)
    expect(ownLook(copy)!.hewDim.value).toBe(0)
    expect(ownLook(copy)!.hewCover).not.toBe(ownLook(m)!.hewCover)
  })
})
