import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ReflectiveMaterial } from './reflectiveMaterial'
import { drawnAsClay, makeClayable, setClay } from './clayView'

function face(baseOpacity = 1): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ color: 0x336699 })
  m.userData.baseOpacity = baseOpacity
  makeClayable(m)
  return m
}

/** Runs the material's shader patch on three's own Phong program. */
function patched(m: THREE.MeshPhongMaterial): { uniforms: Record<string, { value: unknown }>; fragmentShader: string } {
  const lib = THREE.ShaderLib.phong
  const shader = { uniforms: { ...lib.uniforms }, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
  m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer)
  return shader as never
}

describe('clayView', () => {
  it('patches every place it means to in this three.js release', () => {
    const { fragmentShader } = patched(face())
    // A renamed chunk would leave a face half in clay without an error.
    expect(fragmentShader).toContain('uniform float hewClay;')
    expect(fragmentShader).toContain('mix( diffuseColor.rgb, hewClayColor, hewClay )')
    expect(fragmentShader).toContain('mix( normal, hewFormNormal, hewCovered )')
    expect(fragmentShader).toContain('material.specularColor *= 1.0 - hewCovered')
  })

  it('takes a reflective face too, as rough and not metallic, and keeps its shader', () => {
    const m = new ReflectiveMaterial({ color: 0x336699, metalness: 1, roughness: 0 })
    const own = m.customProgramCacheKey()
    makeClayable(m)
    const lib = THREE.ShaderLib.standard
    const shader = { uniforms: { ...lib.uniforms }, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms)
    expect(shader.fragmentShader).toContain('mix( diffuseColor.rgb, hewClayColor, hewClay )')
    expect(shader.fragmentShader).toContain('roughnessFactor = mix( roughnessFactor, 1.0, max( hewClay, hewCover ) )')
    expect(shader.fragmentShader).toContain('metalnessFactor *= 1.0 - max( hewClay, hewCover )')
    expect(shader.fragmentShader).toContain('hewPlainSpecular * ( 1.0 - max( hewClay, hewCover ) )')
    expect(shader.fragmentShader).toContain('hewViewFade')
    expect(m.customProgramCacheKey()).not.toBe(own)
  })

  it('switches through the uniform of each material and leaves its look alone', () => {
    const a = face()
    const b = face()
    const ua = patched(a).uniforms.hewClay
    const ub = patched(b).uniforms.hewClay
    setClay(a, true)
    expect([ua.value, ub.value]).toEqual([1, 0])
    expect(a.color.getHex()).toBe(0x336699)
    setClay(a, false)
    expect(ua.value).toBe(0)
  })

  it('takes see-through materials only when asked to', () => {
    expect(drawnAsClay(face(), null)).toBe(false)
    expect(drawnAsClay(face(), 'opaque_only')).toBe(true)
    expect(drawnAsClay(face(0.3), 'opaque_only')).toBe(false)
    expect(drawnAsClay(face(0.3), 'all')).toBe(true)
    // A material the renderer did not prepare (the print pass's white).
    expect(drawnAsClay(new THREE.MeshBasicMaterial(), 'all')).toBe(false)
  })
})
