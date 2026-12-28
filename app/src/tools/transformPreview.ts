/**
 * Shared helpers for transform-tool preview cloning and cleanup.
 *
 * `buildPreviewClone` deep-clones the rendered mesh for a given objectId and
 * gives the clone its OWN BufferGeometry instances (via geometry.clone()) so
 * that `clearPreview`'s geometry.dispose() calls cannot corrupt the live
 * scene object's shared geometry.
 *
 * `buildMultiPreviewClone` does the same for a group's leaves — its world
 * objects AND its component instances (each pose-preserved) — so every leaf
 * moves together when a group is transformed.
 */

import * as THREE from 'three'
import { RESTING_KEY, cloneFaceMaterial, type Resting } from '../viewport/faceLook'
import { PREVIEW_EDGE_FALLBACK, PREVIEW_EDGE_TOKEN, readPreviewTint } from './previewTint'

/**
 * `userData` key marking a preview object as a GHOST OF SESSION GEOMETRY: a
 * stand-in, in world coordinates, for what the gesture will commit — a
 * transform tool's faded clone of the selection, Push/Pull's swept prism,
 * Offset's offset loops. Inside a component session, every other placement
 * of the definition shows the committed edit through its own pose
 * (ARCHITECTURE.md 2.11), so the viewport's sibling preview mirror draws
 * exactly these objects through each sibling's frame while the gesture is
 * in flight — and nothing else in the shared preview group (a rubber-band
 * leader, a protractor disk, a station marker, an annotation being
 * dragged), which belongs to the cursor, not to the geometry. Every builder
 * here marks what it returns; a tool that hand-builds a geometry ghost
 * marks it with `markSessionGhost`.
 */
export const SESSION_GHOST_KEY = 'sessionGhost'

/** Mark `obj` (the ROOT of a ghost subtree) as session geometry — see
 *  `SESSION_GHOST_KEY`. Returns `obj` for chaining. */
export function markSessionGhost<T extends THREE.Object3D>(obj: T): T {
  obj.userData[SESSION_GHOST_KEY] = true
  return obj
}

/** Whether `obj` is the root of a marked ghost subtree (`markSessionGhost`). */
export function isSessionGhost(obj: THREE.Object3D): boolean {
  return obj.userData[SESSION_GHOST_KEY] === true
}

/** `userData` key on the root of a cloned object or placement: what it is a
 *  ghost of. As text: three copies `userData` by way of JSON. */
const GHOST_OF_KEY = 'ghostOf'
interface GhostOfText { kind: GhostOf['kind']; id: string; member?: string }
export type GhostOf = { kind: 'object'; id: bigint } | { kind: 'instance'; id: bigint; member: bigint | null }

/** What the ghosts under `root` are ghosts of. */
export function ghostSources(root: THREE.Object3D): GhostOf[] {
  const out: GhostOf[] = []
  root.traverse((o) => {
    const of = o.userData[GHOST_OF_KEY] as GhostOfText | undefined
    if (of === undefined) return
    const id = BigInt(of.id)
    out.push(of.kind === 'object' ? { kind: 'object', id } : { kind: 'instance', id, member: of.member === undefined ? null : BigInt(of.member) })
  })
  return out
}

/** Draw a ghost's faces in full, as the thing itself on its way, or half
 *  see-through, as a copy that is not there yet (how a ghost is built). */
export function setGhostSolid(root: THREE.Object3D, solid: boolean): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || isLineLike(o)) return
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const rest = (m as THREE.Material).userData[RESTING_KEY] as Resting | undefined
      if (rest === undefined) continue
      const transparent = solid ? rest.transparent : true
      // three compiles an opaque variant of a material that is not
      // `transparent`, so flipping the flag needs a recompile.
      if (m.transparent !== transparent) m.needsUpdate = true
      m.transparent = transparent
      m.opacity = solid ? rest.opacity : GHOST_OPACITY
      m.depthWrite = solid && rest.depthWrite
    }
  })
}

const GHOST_OPACITY = 0.5

/** A clone of `m` for a drag overlay. A transform ghost is a drag overlay,
 *  never a sectioned solid — but Material.clone() deep-copies clippingPlanes
 *  into a FROZEN snapshot, so a clone of a clipped object would render cut at
 *  the grab-time plane position no matter where it's dragged. Strip the clip
 *  so the ghost is never clipped, like every other overlay. */
function overlayMaterial(m: THREE.Material): THREE.Material {
  const c = cloneFaceMaterial(m)
  const rest = (m.userData[RESTING_KEY] as Resting | undefined) ?? { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite }
  c.userData[RESTING_KEY] = rest
  c.opacity = rest.opacity
  c.transparent = true
  c.depthWrite = false
  c.clippingPlanes = null
  return c
}

/**
 * Clone a mesh's material(s) and make the clone(s) semi-transparent. Face
 * meshes are multi-material (one entry per material group), so the
 * material may be an array; edge meshes are single-material. Returns the same
 * shape (array or single) so it can be assigned straight back to `.material`.
 */
function fadePreviewMaterial(
  material: THREE.Material | THREE.Material[],
): THREE.Material | THREE.Material[] {
  const fade = (m: THREE.Material): THREE.Material => {
    const c = overlayMaterial(m)
    c.opacity = GHOST_OPACITY
    return c
  }
  return Array.isArray(material) ? material.map(fade) : fade(material)
}

/** Whether `obj` draws lines: plain line segments, or three.js's fat-line
 *  `LineSegments2`, which is a Mesh subclass and would otherwise be faded
 *  like a face. */
function isLineLike(obj: THREE.Object3D): obj is THREE.LineSegments | THREE.Mesh {
  return obj instanceof THREE.LineSegments || (obj as { isLineSegments2?: boolean }).isLineSegments2 === true
}

/**
 * Turn one node of a cloned subtree into ghost: it gets its own geometry
 * (so `clearPreview`'s dispose cannot corrupt the live object). Faces fade to
 * half opacity; lines KEEP their opacity and draw after the faded faces, so
 * the contour of what is being moved stays readable through the ghost
 * instead of fading with it.
 */
function ghostNode(child: THREE.Object3D): void {
  if (isLineLike(child)) {
    child.geometry = child.geometry.clone()
    const keep = (m: THREE.Material) => overlayMaterial(m)
    child.material = Array.isArray(child.material) ? child.material.map(keep) : keep(child.material)
    child.renderOrder = Math.max(child.renderOrder, 0) + 1
  } else if (child instanceof THREE.Mesh) {
    child.geometry = child.geometry.clone()
    child.material = fadePreviewMaterial(child.material)
  }
}

/**
 * Clone the mesh sub-group for one object and make it semi-transparent.
 * Returns null if the source group is not found.
 */
function cloneObjectMesh(
  objectsGroup: THREE.Group,
  objectId: bigint,
): THREE.Object3D | null {
  const name = `Object_${objectId}`
  let sourceGroup: THREE.Object3D | undefined
  objectsGroup.traverse((child) => {
    if (child.name === name) sourceGroup = child
  })
  if (sourceGroup === undefined) return null

  const clone = sourceGroup.clone(true)
  clone.traverse(ghostNode)
  clone.userData = { ...clone.userData, [GHOST_OF_KEY]: { kind: 'object', id: objectId.toString() } satisfies GhostOfText }
  return clone
}

/**
 * Build a semi-transparent THREE.js clone of the object's rendered mesh for
 * use as a drag preview.  Returns null if the source group is not found.
 *
 * The clone owns its own BufferGeometry (cloned, not shared) so that
 * clearPreview() can safely dispose it without affecting the live object.
 */
export function buildPreviewClone(
  objectsGroup: THREE.Group | null,
  objectId: bigint,
): THREE.Object3D | null {
  if (objectsGroup === null) return null
  const clone = cloneObjectMesh(objectsGroup, objectId)
  return clone === null ? null : markSessionGhost(clone)
}

/**
 * Build a semi-transparent clone of an instance's THREE.Group for use as a
 * drag preview. Returns null if the source group is not found.
 *
 * A materialized instance keeps its world pose ONLY in `instanceGroup.matrix`
 * (SceneRenderer._materialize sets `matrixAutoUpdate = false` and copies the
 * placement pose there); the child face/edge geometry is definition-LOCAL. So
 * the preview MUST preserve that pose on the cloned group — otherwise the
 * ghost renders at the definition origin (typically the first placement),
 * detached from the instance the user actually grabbed.
 *
 * The pose is a full affine (it may be non-uniformly scaled or mirrored, i.e.
 * negative-determinant), so it stays in the matrix rather than round-tripping
 * through position/quaternion/scale. The transform tools translate/rotate/scale
 * the returned object by driving its `.position` (Move) or `applyMatrix4`
 * (Rotate/Scale) — both of which reset and recompose that object's own
 * transform. Driving the posed clone directly would therefore clobber the
 * pose, so the clone is nested under an identity OUTER wrapper: the tool drives
 * the wrapper in world space and it composes with the child's preserved pose,
 * moving the ghost from the instance's real location.
 */
export function buildInstancePreviewClone(
  instanceGroup: THREE.Group | null,
): THREE.Object3D | null {
  const posed = clonePosedInstanceGroup(instanceGroup)
  if (posed === null) return null
  // Identity wrapper the tool drives; its transform composes with the child's
  // preserved pose in world space.
  const wrapper = new THREE.Group()
  wrapper.name = 'InstancePreview'
  wrapper.add(posed)
  return markSessionGhost(wrapper)
}

/**
 * Clone one definition member as it is rendered through `instanceGroup`.
 * Member geometry is definition-local while the instance's full affine pose
 * lives on its parent group, so the filtered clone keeps that parent matrix
 * and is wrapped in the same identity transform shell as a whole-instance
 * preview.
 */
export function buildInstanceMemberPreviewClone(
  instanceGroup: THREE.Group | null,
  instanceId: bigint,
  memberId: bigint,
): THREE.Object3D | null {
  if (instanceGroup === null) return null
  const posed = new THREE.Group()
  posed.name = `InstanceMember_${instanceId}_${memberId}`
  posed.matrixAutoUpdate = false
  posed.matrix.copy(instanceGroup.matrix)
  posed.matrixWorldNeedsUpdate = true
  // SceneRenderer names a materialized placement's meshes
  // `InstanceFace_${instanceId}_${memberId}_${placementIndex}` /
  // `InstanceEdge_${instanceId}_${memberId}_${placementIndex}` (the index
  // suffix disambiguates a nested definition placing the same member more
  // than once) — match by PREFIX rather than the exact pre-index name. K1/K2
  // in-context member editing (this function's only caller) is refused on a
  // nested definition (Viewport's `component_has_nested_members` gate), so
  // `activeInstance`'s definition here is always flat and `memberId` has
  // exactly one placement — but matching by prefix, rather than hard-coding
  // `_0`, keeps this correct even if that invariant ever loosens.
  const wantedPrefixes = [`InstanceFace_${instanceId}_${memberId}_`, `InstanceEdge_${instanceId}_${memberId}_`]
  for (const child of instanceGroup.children) {
    if (!wantedPrefixes.some((prefix) => child.name.startsWith(prefix))) continue
    const clone = child.clone(true)
    clone.traverse(ghostNode)
    posed.add(clone)
  }
  if (posed.children.length === 0) return null
  posed.userData[GHOST_OF_KEY] = { kind: 'instance', id: instanceId.toString(), member: memberId.toString() } satisfies GhostOfText
  const wrapper = new THREE.Group()
  wrapper.name = 'InstanceMemberPreview'
  wrapper.add(posed)
  return markSessionGhost(wrapper)
}

/**
 * Clone a materialized instance's THREE.Group as a pose-preserved, faded ghost:
 * `matrixAutoUpdate` off with the instance's world pose copied into the matrix,
 * over cloned (owned) definition-local geometry. Returns null if the source is
 * null.
 *
 * The returned group holds the FULL affine pose in its matrix — never a
 * position/quaternion/scale that would drop a non-uniform scale or a mirror —
 * so a parent (the driven wrapper for a single instance, or the shared group
 * container for a grouped instance) composes its world-space transform on top
 * of the pose without disturbing it.
 */
function clonePosedInstanceGroup(
  instanceGroup: THREE.Group | null,
): THREE.Object3D | null {
  if (instanceGroup === null) return null
  const posed = instanceGroup.clone(true)
  // Keep the instance's world pose on the cloned group so the ghost starts
  // exactly on that instance (clone() already copies the matrix, but pin it
  // explicitly so the preview does not depend on the source group's
  // matrixAutoUpdate state).
  posed.matrixAutoUpdate = false
  posed.matrix.copy(instanceGroup.matrix)
  posed.matrixWorldNeedsUpdate = true
  posed.traverse(ghostNode)
  const id = /^Instance_(\d+)$/.exec(instanceGroup.name)?.[1]
  if (id !== undefined) posed.userData = { ...posed.userData, [GHOST_OF_KEY]: { kind: 'instance', id } satisfies GhostOfText }
  return posed
}

/** Line color for a sketch drag preview — matches the live sketch line color
 * (`SKETCH_LINE_COLOR` in SceneRenderer) so the ghost reads as "this sketch". */
const SKETCH_PREVIEW_LINE_COLOR = 0x2266cc

/**
 * Build a semi-transparent THREE.LineSegments ghost from a sketch's
 * world-space line positions (as returned by `wasmScene.sketch_lines`).
 * Returns null if the sketch currently has no lines.
 */
export function buildSketchPreviewClone(
  linePositions: Float32Array | number[],
): THREE.Object3D | null {
  if (linePositions.length === 0) return null
  const positions = linePositions instanceof Float32Array
    ? linePositions
    : new Float32Array(linePositions)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const mat = fadePreviewMaterial(
    new THREE.LineBasicMaterial({ color: SKETCH_PREVIEW_LINE_COLOR, linewidth: 2 }),
  ) as THREE.LineBasicMaterial
  return markSessionGhost(new THREE.LineSegments(geo, mat))
}

/**
 * Build a combined semi-transparent preview for a group's renderable leaves —
 * its world Objects (`leafObjectIds`) AND its component instances
 * (`leafInstanceGroups`, the live materialized groups) — so all leaves move
 * together as one unit. A group's leaves are its objects PLUS its instances
 * (see `Document::leaf_objects_under` / `leaf_instances_under`); leaving the
 * instances out froze them in place during the whole drag.
 *
 * Object clones carry baked world-space geometry, so they ride the container's
 * transform directly. Instance clones preserve their own world pose in their
 * matrix (via `clonePosedInstanceGroup`) — the container is the single object
 * the tool drives, and its world-space delta composes on top of each instance's
 * pose. Returns a THREE.Group containing all found clones, or null if none found.
 */
export function buildMultiPreviewClone(
  objectsGroup: THREE.Group | null,
  leafObjectIds: bigint[],
  leafInstanceGroups: (THREE.Group | null)[] = [],
): THREE.Group | null {
  const container = new THREE.Group()
  container.name = 'MultiPreview'
  let found = 0
  if (objectsGroup !== null) {
    for (const id of leafObjectIds) {
      const clone = cloneObjectMesh(objectsGroup, id)
      if (clone !== null) {
        container.add(clone)
        found++
      }
    }
  }
  for (const instanceGroup of leafInstanceGroups) {
    const clone = clonePosedInstanceGroup(instanceGroup)
    if (clone !== null) {
      container.add(clone)
      found++
    }
  }
  if (found === 0) return null
  return markSessionGhost(container)
}

/** Ghost tint for an additive push/pull drag (material being added) — matches
 * the push/pull arrow's existing accent color. */
const SWEPT_PRISM_ADD_COLOR = 0xee8800
/** Ghost tint for a subtractive drag (material being removed / cut through) —
 * a reddish warning tone so the direction of the operation reads at a glance. */
const SWEPT_PRISM_CUT_COLOR = 0xdd4422

/**
 * Triangulate a closed 3D polygon loop (no duplicate closing vertex) by
 * projecting onto the plane perpendicular to `normal` and delegating to
 * `THREE.ShapeUtils.triangulateShape`. The axis with the largest |normal|
 * component is dropped, which keeps the projection non-degenerate for any
 * mostly-planar input. Returns vertex-index triangles into `points`, or an
 * empty array if triangulation fails or the loop is degenerate.
 */
function triangulatePolygon3D(
  points: THREE.Vector3[],
  normal: THREE.Vector3,
): number[][] {
  if (points.length < 3) return []

  // Drop the axis with the largest |normal| component so the remaining two
  // axes give a non-degenerate 2D projection of the (mostly-planar) loop.
  const ax = Math.abs(normal.x)
  const ay = Math.abs(normal.y)
  const az = Math.abs(normal.z)
  const project: (p: THREE.Vector3) => THREE.Vector2 =
    ax >= ay && ax >= az
      ? (p) => new THREE.Vector2(p.y, p.z)
      : ay >= az
        ? (p) => new THREE.Vector2(p.x, p.z)
        : (p) => new THREE.Vector2(p.x, p.y)

  const contour2D = points.map(project)
  try {
    return THREE.ShapeUtils.triangulateShape(contour2D, [])
  } catch {
    return []
  }
}

/**
 * Build a translucent swept-prism ghost: a base cap at `boundary`, a top cap
 * at `boundary` offset by `normal * distance`, and quad side walls connecting
 * the two loops edge-by-edge. Used by PushPullTool to preview the solid that
 * push/pull will actually produce, instead of a bare arrow.
 *
 * `boundary` is an ordered closed loop of world-space points (no duplicate
 * closing vertex); it may be non-convex or many-sided. Caps are triangulated
 * via `triangulatePolygon3D` so non-convex loops (L-shapes) and facet circles
 * (N-gons) both work. Returns null for degenerate input (fewer than 3 boundary
 * vertices, or a near-zero distance) rather than throwing.
 *
 * The faces carry their contour (base loop, top loop, a side edge at each
 * real corner) as a child, so the prism's shape reads through its tint.
 * The returned Object3D is built from Mesh and LineSegments only, so the
 * shared `clearPreview` (which disposes Mesh/LineSegments geometries and
 * materials) fully cleans it up between drag frames.
 */
export function buildSweptPrismPreview(
  boundary: Float32Array | number[],
  normal: [number, number, number],
  distance: number,
  /** Overrides the add/cut tint (extrude-as-new mode tints both signs alike). */
  tint?: number,
  /** The contour's color (the theme's `--preview-edge`). */
  edgeColor: number = readPreviewTint(PREVIEW_EDGE_TOKEN, PREVIEW_EDGE_FALLBACK),
): THREE.Object3D | null {
  if (Math.abs(distance) < 1e-6) return null

  const vertexCount = Math.floor(boundary.length / 3)
  if (vertexCount < 3) return null

  const n = new THREE.Vector3(normal[0], normal[1], normal[2])
  const base: THREE.Vector3[] = []
  for (let i = 0; i < vertexCount; i++) {
    base.push(new THREE.Vector3(boundary[i * 3], boundary[i * 3 + 1], boundary[i * 3 + 2]))
  }
  const offset = n.clone().multiplyScalar(distance)
  const top = base.map((p) => p.clone().add(offset))

  const capTriangles = triangulatePolygon3D(base, n)
  if (capTriangles.length === 0) return null

  const positions: number[] = []
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }

  // Base cap — winding flipped so its outward normal faces away from the
  // sweep direction (matches the top cap's natural winding facing +normal).
  for (const [i0, i1, i2] of capTriangles) {
    pushTri(base[i0], base[i2], base[i1])
  }
  // Top cap.
  for (const [i0, i1, i2] of capTriangles) {
    pushTri(top[i0], top[i1], top[i2])
  }
  // Side walls — one quad (two triangles) per boundary edge.
  for (let i = 0; i < vertexCount; i++) {
    const j = (i + 1) % vertexCount
    pushTri(base[i], base[j], top[j])
    pushTri(base[i], top[j], top[i])
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()

  // Shaded, so the prism's sides read apart from its caps; the emissive
  // share keeps the tint legible on a side turned away from the light.
  const color = tint ?? (distance > 0 ? SWEPT_PRISM_ADD_COLOR : SWEPT_PRISM_CUT_COLOR)
  const mat = new THREE.MeshLambertMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 996
  // The contour rides as the faces' child, so the prism stays one Mesh root
  // for every reader of the ghost (the sibling mirror, the tint checks).
  mesh.add(buildPrismContour(base, top, edgeColor))
  return markSessionGhost(mesh)
}

/** A turn sharper than this at a boundary vertex is a corner: the prism
 *  draws a side edge there. Gentler turns are a curve's facets (a circle's
 *  24 sides turn 15° each), which a solid draws without seams. */
const PRISM_CORNER_MIN_TURN = 0.35

/** Render order of a ghost's contour: above its faces (996). */
const GHOST_CONTOUR_RENDER_ORDER = 997

/**
 * The contour of a swept prism: its base loop, its top loop, and a side
 * edge at each real corner. Collinear boundary points and a curve's facets
 * get no side edge, matching how the solid will be drawn once committed.
 */
function buildPrismContour(base: THREE.Vector3[], top: THREE.Vector3[], edgeColor: number): THREE.LineSegments {
  const n = base.length
  const out: number[] = []
  const seg = (a: THREE.Vector3, b: THREE.Vector3) => out.push(a.x, a.y, a.z, b.x, b.y, b.z)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    seg(base[i], base[j])
    seg(top[i], top[j])
  }
  for (let i = 0; i < n; i++) {
    const prev = base[(i + n - 1) % n]
    const next = base[(i + 1) % n]
    const into = base[i].clone().sub(prev)
    const out_ = next.clone().sub(base[i])
    if (into.lengthSq() < 1e-18 || out_.lengthSq() < 1e-18) continue
    const turn = into.angleTo(out_)
    if (turn > PRISM_CORNER_MIN_TURN) seg(base[i], top[i])
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3))
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, depthWrite: false, depthTest: false }),
  )
  lines.name = 'GhostContour'
  lines.renderOrder = GHOST_CONTOUR_RENDER_ORDER
  return lines
}

/** `userData` key on an overlay that draws a LIVE object's geometry without
 *  owning it: `clearPreview` disposes its material, never its geometry. */
const BORROWED_GEOMETRY_KEY = 'borrowedGeometry'

/** Render order of a live object's edges redrawn over a ghost. */
const EDGE_OVERLAY_RENDER_ORDER = 998

/**
 * The live edges of the object a tool is working on, redrawn above the
 * tool's ghost. The ghost tints without writing depth and is drawn over
 * everything, so without this the object's own edges wash out under it
 * while the gesture runs. The overlay keeps depth testing: an edge the
 * object hides stays hidden, every edge in view stays crisp. It shares the
 * live geometry (no copy per drag frame) and is not session geometry, so
 * the sibling mirror leaves it alone.
 *
 * `objectId` names a world object (its `Object_${id}` group); with
 * `instance`, it names a definition member drawn through that instance's
 * group instead. Returns null when nothing is drawn for it (an instanced
 * placement, a stale id).
 */
export function buildEdgeOverlay(
  objectsGroup: THREE.Group | null,
  objectId: bigint,
  instance: { id: bigint; group: THREE.Group | null } | null = null,
): THREE.Group | null {
  const sources: THREE.Object3D[] = []
  if (instance !== null) {
    const prefix = `InstanceEdge_${instance.id}_${objectId}_`
    for (const child of instance.group?.children ?? []) {
      if (child.name.startsWith(prefix)) sources.push(child)
    }
  } else if (objectsGroup !== null) {
    const name = `Object_${objectId}`
    let found: THREE.Object3D | undefined
    objectsGroup.traverse((child) => {
      if (found === undefined && child.name === name) found = child
    })
    if (found !== undefined) sources.push(found)
  }
  const overlay = new THREE.Group()
  overlay.name = 'EdgeOverlay'
  for (const source of sources) {
    source.updateWorldMatrix(true, true)
    source.traverseVisible((node) => {
      if (!(node instanceof THREE.LineSegments) || node.material instanceof Array) return
      const copy = new THREE.LineSegments(node.geometry, overlayMaterial(node.material))
      copy.matrixAutoUpdate = false
      copy.matrix.copy(node.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
      copy.renderOrder = EDGE_OVERLAY_RENDER_ORDER
      copy.userData[BORROWED_GEOMETRY_KEY] = true
      overlay.add(copy)
    })
  }
  return overlay.children.length === 0 ? null : overlay
}

/**
 * Dispose all geometries and materials owned by the preview group, then
 * clear it.  Safe to call even when the group is empty.
 */
export function clearPreview(previewGroup: THREE.Group): void {
  const disposeMaterial = (m: THREE.Material | THREE.Material[]) => {
    if (Array.isArray(m)) m.forEach((mm) => mm.dispose())
    else if (m instanceof THREE.Material) m.dispose()
  }
  previewGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      disposeMaterial(child.material)
    }
    if (child instanceof THREE.LineSegments) {
      if (child.userData[BORROWED_GEOMETRY_KEY] !== true) child.geometry.dispose()
      disposeMaterial(child.material)
    }
  })
  previewGroup.clear()
}
