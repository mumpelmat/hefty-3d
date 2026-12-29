/**
 * Where a component instance is SHOWN. A component that always faces the
 * camera is drawn, picked and snapped to turned toward the view, while its
 * saved pose stays (`instance_pose`). What maps geometry to or from the screen
 * reads the pose here; what copies, saves or lists a placement reads the saved
 * one. For every other instance the two are the same.
 *
 * The view-turned reads are optional: a model viewer's kernel and the unit
 * tests' stand-ins have none, and show every instance as it is saved.
 */
export interface PosedScene {
  instance_pose(instance: bigint): ArrayLike<number> | undefined
  instance_view_pose?(instance: bigint): Float64Array | undefined
}

export interface PlacedScene extends PosedScene {
  instance_expanded_local_poses(instance: bigint): Float64Array
  instance_view_local_poses?(instance: bigint): Float64Array
}

/** The pose `instance` is shown at, a row-major 3×4 affine. */
export function shownPose<S extends PosedScene>(scene: S, instance: bigint): ReturnType<S['instance_pose']> {
  return (scene.instance_view_pose?.(instance) ?? scene.instance_pose(instance)) as ReturnType<S['instance_pose']>
}

/** Each expanded part's place relative to {@link shownPose}, 12 numbers each. */
export function shownLocalPoses(scene: PlacedScene, instance: bigint): Float64Array {
  return scene.instance_view_local_poses?.(instance) ?? scene.instance_expanded_local_poses(instance)
}
