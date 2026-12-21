//! Moving a solid's corners and edges across the wasm boundary (the
//! solid-corner-move one-pager): Move and Edit Vertex on a solid's own
//! corner or edge. A child `#[wasm_bindgen] impl Scene` block like
//! `curves_api`.
//!
//! Points cross as a flat `Vec<f64>` (x, y, z per corner, in the object's
//! coordinates: world for a world object); the move as three numbers. A
//! trailing partial triple is ignored, so a malformed list can only name
//! fewer corners, which answers `EmptySelection` when it names none.

use wasm_bindgen::prelude::*;

use crate::{ApiError, Scene, doc_err, recording};
use kernel::WatertightState;
use kernel::math::{Point3, Vec3};

fn points_of(flat: &[f64]) -> Vec<Point3> {
    // `as_chunks` leaves a trailing partial triple in its remainder.
    flat.as_chunks::<3>()
        .0
        .iter()
        .map(|&[x, y, z]| Point3::new(x, y, z))
        .collect()
}

#[wasm_bindgen]
impl Scene {
    /// Whether `(x, y, z)` is a corner of `object` that Move and Edit
    /// Vertex can take: a watertight object in reach (visible, unlocked,
    /// not inside a component unless its session is open) with a vertex
    /// there. The tools offer the corner from this.
    pub fn is_solid_corner(&self, object: u64, x: f64, y: f64, z: f64) -> bool {
        self.doc
            .is_solid_corner(crate::object_id(object), Point3::new(x, y, z))
    }

    /// Every corner of face `face` of `object` (its outer loop, then each
    /// hole), as flat `x, y, z` triples in the object's coordinates at full
    /// precision, each corner once: the points Move hands
    /// [`Scene::move_solid_vertices`] to carry a whole face. Empty for a
    /// stale object or face.
    pub fn solid_face_corners(&self, object: u64, face: u64) -> Vec<f64> {
        use slotmap::KeyData;
        let Some(obj) = self.doc.object(crate::object_id(object)) else {
            return Vec::new();
        };
        let fid = kernel::FaceId::from(KeyData::from_ffi(face));
        let Some(f) = obj.faces().get(fid) else {
            return Vec::new();
        };
        let mut seen: Vec<Point3> = Vec::new();
        for l in std::iter::once(f.outer_loop).chain(f.inner_loops.iter().copied()) {
            for p in obj.loop_positions(l) {
                if !seen.contains(&p) {
                    seen.push(p);
                }
            }
        }
        seen.iter().flat_map(|p| [p.x, p.y, p.z]).collect()
    }

    /// What [`Scene::move_solid_vertices`] would make of `object`, as render
    /// buffers, without changing anything: the drag preview. Throws the
    /// commit's codes, so the tool shows a refusal red before the click:
    /// `UnknownObject`, `UnknownComponent`, `LockedNode`, `EmptySelection`
    /// (no corner at a point), `ShapeNeedsSolid`, `SolidMoveSelfIntersects`,
    /// `ShapeDegenerate`.
    pub fn move_solid_vertices_preview(
        &self,
        object: u64,
        points: Vec<f64>,
        dx: f64,
        dy: f64,
        dz: f64,
    ) -> Result<crate::MeshJs, ApiError> {
        let after = self
            .doc
            .move_solid_vertices_preview(
                crate::object_id(object),
                &points_of(&points),
                Vec3::new(dx, dy, dz),
            )
            .map_err(doc_err)?;
        let mesh = tessellate::tessellate(&after, self.doc.materials())
            .map_err(|e| crate::api_err(&e, &e))?;
        Ok(crate::MeshJs {
            mesh,
            watertight: after.watertight() == WatertightState::Watertight,
        })
    }

    /// Moves the corners of `object` at `points` by `(dx, dy, dz)`, the
    /// faces around them folding where they leave their plane (one undo
    /// step, "Move"). Codes as [`Scene::move_solid_vertices_preview`].
    /// Recorded.
    pub fn move_solid_vertices(
        &mut self,
        object: u64,
        points: Vec<f64>,
        dx: f64,
        dy: f64,
        dz: f64,
    ) -> Result<crate::DocChangeJs, ApiError> {
        self.ensure_not_busy()?;
        let change = self
            .doc
            .move_solid_vertices(
                crate::object_id(object),
                &points_of(&points),
                Vec3::new(dx, dy, dz),
            )
            .map_err(doc_err)?;
        self.reconcile(&change);
        recording::record(recording::RecordedCall::MoveSolidVertices {
            object,
            points,
            delta: [dx, dy, dz],
        });
        Ok(crate::DocChangeJs { inner: change })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 2 × 1 × 1 m box on the ground, drawn the way the app draws it.
    fn ground_box(scene: &mut Scene) -> u64 {
        let sketch = scene.begin_ground_sketch().unwrap();
        scene.sketch_begin_gesture(sketch).unwrap();
        let c = [(0.0, 0.0), (2.0, 0.0), (2.0, 1.0), (0.0, 1.0)];
        for i in 0..4 {
            let ((ax, ay), (bx, by)) = (c[i], c[(i + 1) % 4]);
            scene
                .sketch_add_segment(sketch, ax, ay, 0.0, bx, by, 0.0)
                .unwrap();
        }
        scene.sketch_end_gesture(sketch).unwrap();
        let region = scene.sketch_regions(sketch).unwrap()[0];
        scene.extrude_region(sketch, region, 1.0).unwrap()
    }

    fn face_count(scene: &Scene, object: u64) -> usize {
        scene
            .doc
            .object(crate::object_id(object))
            .unwrap()
            .faces()
            .len()
    }

    #[test]
    fn a_corner_is_offered_only_where_the_solid_has_one() {
        let mut scene = Scene::new();
        let object = ground_box(&mut scene);
        assert!(scene.is_solid_corner(object, 2.0, 1.0, 1.0));
        assert!(!scene.is_solid_corner(object, 1.0, 0.5, 1.0));
    }

    #[test]
    fn preview_and_commit_agree_and_the_commit_records_and_replays() {
        recording::reset();
        let mut scene = Scene::new();
        scene.start_recording();
        let object = ground_box(&mut scene);
        let preview = scene
            .move_solid_vertices_preview(object, vec![2.0, 1.0, 1.0], 0.0, 0.0, 0.5)
            .unwrap();
        assert!(preview.watertight);
        scene
            .move_solid_vertices(object, vec![2.0, 1.0, 1.0], 0.0, 0.0, 0.5)
            .unwrap();
        assert_eq!(face_count(&scene, object), 7);
        scene.stop_recording();
        let golden = scene.state_hash();
        let json = scene.take_recording();
        assert_eq!(json.matches(r#""method":"move_solid_vertices""#).count(), 1);
        let mut replayed = Scene::new();
        assert_eq!(replayed.replay(&json).unwrap(), golden);
    }

    #[test]
    fn a_drag_through_the_solid_answers_the_typed_code_and_changes_nothing() {
        let mut scene = Scene::new();
        let object = ground_box(&mut scene);
        let before = scene.state_hash();
        let err = scene
            .move_solid_vertices_preview(object, vec![2.0, 1.0, 1.0], -1.0, 0.0, -2.5)
            .err()
            .unwrap();
        assert!(err.0.starts_with("SolidMoveSelfIntersects"), "{}", err.0);
        let err = scene
            .move_solid_vertices(object, vec![2.0, 1.0, 1.0], -1.0, 0.0, -2.5)
            .err()
            .unwrap();
        assert!(err.0.starts_with("SolidMoveSelfIntersects"), "{}", err.0);
        assert_eq!(scene.state_hash(), before);
    }

    #[test]
    fn a_point_list_naming_no_corner_selects_nothing() {
        let mut scene = Scene::new();
        let object = ground_box(&mut scene);
        let err = scene
            .move_solid_vertices(object, vec![2.0, 1.0], 0.0, 0.0, 1.0)
            .err()
            .unwrap();
        assert!(err.0.starts_with("EmptySelection"), "{}", err.0);
    }
}
