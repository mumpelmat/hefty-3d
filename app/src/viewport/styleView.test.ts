import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { readStyle } from '../styles/styleSettings'
import { colorOfTag, tagColor, UNTAGGED_COLOR, type TagScene } from '../styles/tagColors'
import { axisEdges, edgeLook, setEdgeLook } from './edgeLook'
import { needsLinePass } from './linePass'
import { StyleBackdrop, markBox } from './styleBackdrop'

describe('needsLinePass', () => {
  it('is for lines WebGL cannot draw, and for faces that hide them', () => {
    const needs = (s: unknown) => needsLinePass(readStyle(s))
    expect(needs({})).toBe(false)
    expect(needs({ edges: { show: false, width: 4, stroke: 'chalk' } })).toBe(false)
    expect(needs({ edges: { width: 2 } })).toBe(true)
    expect(needs({ edges: { stroke: 'chalk' } })).toBe(true)
    expect(needs({ edges: { show: false, outline: 2 } })).toBe(true)
    expect(needs({ faces: { mode: 'hidden' } })).toBe(true)
  })
})

describe('markBox', () => {
  it('keeps the shape of the picture and stands off the edge', () => {
    // A wide logo in a 1000 x 500 view: 200 px wide, 100 px tall.
    const [x, y, w, h] = markBox('bottom-right', 0.2, 2, 1000, 500)
    expect([w * 1000, h * 500]).toEqual([200, 100])
    expect([x * 1000, y * 500].map(Math.round)).toEqual([784, 16])
    // A tall one is measured by its height.
    const tall = markBox('top-left', 0.2, 0.5, 1000, 500)
    expect([tall[2] * 1000, tall[3] * 500].map(Math.round)).toEqual([50, 100])
    expect(Math.round((1 - tall[1] - tall[3]) * 500)).toBe(16)
  })

  it('fills the view without bending the picture', () => {
    for (const aspect of [0.4, 1, 3]) {
      const [x, y, w, h] = markBox('fill', 0.2, aspect, 1000, 500)
      expect((w * 1000) / (h * 500)).toBeCloseTo(aspect, 6)
      expect(x).toBeLessThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(0)
      expect(Math.min(w, h)).toBeCloseTo(1, 6)
    }
  })
})

describe('StyleBackdrop', () => {
  it('shows only with a style, and covers faces only for hidden line', () => {
    const b = new StyleBackdrop()
    expect(b.group.visible).toBe(false)
    b.setStyle(readStyle({ faces: { mode: 'hidden' } }), () => null)
    const cover = b.group.children[1]
    expect([b.group.visible, cover.visible]).toEqual([true, true])
    b.setStyle(readStyle({}), () => null)
    expect([b.group.visible, cover.visible]).toEqual([true, false])
    b.setStyle(null, () => null)
    expect(b.group.visible).toBe(false)
    b.dispose()
  })
})

describe('axisEdges', () => {
  it('keeps the change a material already has and follows the shared look', () => {
    const look = edgeLook()
    const m = new THREE.LineBasicMaterial()
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n// mine') }
    m.customProgramCacheKey = () => 'mine'
    axisEdges(m, look)
    const lib = THREE.ShaderLib.basic
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer)
    expect(shader.vertexShader).toContain('// mine')
    expect(shader.fragmentShader).toContain('hewByAxis')
    expect(m.customProgramCacheKey()).toContain('mine')
    setEdgeLook(look, readStyle({ edges: { byAxis: true, color: '#ffffff' } }).edges)
    expect(shader.uniforms.hewByAxis.value).toBe(1)
    setEdgeLook(look, null)
    expect(shader.uniforms.hewByAxis.value).toBe(0)
  })
})

describe('tagColor', () => {
  const scene: TagScene = {
    node_tags: (kind, id) => (kind === 1 && id === 9n ? ['Walls'] : kind === 0 && id === 2n ? ['Roof', 'Walls'] : []),
    node_parent: (kind, id) => (kind === 0 && id === 1n ? 8n : kind === 1 && id === 8n ? 9n : undefined),
  }

  it('takes the first tag of a node, else the nearest one around it', () => {
    expect(tagColor(scene, 0, 2n)).toBe(colorOfTag('Roof'))
    expect(tagColor(scene, 0, 1n)).toBe(colorOfTag('Walls'))
    expect(tagColor(scene, 2, 1n)).toBe(UNTAGGED_COLOR)
  })

  it('survives a node that is gone', () => {
    const gone: TagScene = { node_tags: () => { throw new Error('stale') }, node_parent: () => undefined }
    expect(tagColor(gone, 0, 1n)).toBe(UNTAGGED_COLOR)
  })
})
