import * as THREE from 'three'

/**
 * The material of a faces-only pass that writes view-space normals (ambient
 * occlusion, the silhouettes of a print): both sides drawn, every normal on
 * the side of the camera.
 *
 * Plain `MeshNormalMaterial` with `DoubleSide` turns a normal over by the
 * winding on screen (`gl_FrontFacing`). three.js corrects the winding for a
 * mirrored object but not for a mirrored slot of an `InstancedMesh`, whose
 * pose only the shader knows, so every face of a mirrored copy pointed into
 * its solid and ambient occlusion drew it black. Here the drawn surface
 * decides, from its own slope on screen: right for any pose, for the back
 * of an open shell and behind a section cut, and curved faces keep their
 * smooth normals.
 */
export function faceNormalMaterial(): THREE.MeshNormalMaterial {
  const m = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacePosition;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFacePosition = mvPosition.xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec3 vFacePosition;\nvoid main() {')
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        vec3 towardsCamera = cross(dFdx(vFacePosition), dFdy(vFacePosition));
        if (dot(normal, towardsCamera) < 0.0) normal = -normal;`,
      )
  }
  m.customProgramCacheKey = () => 'hew-face-normal'
  return m
}
