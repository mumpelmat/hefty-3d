//! Executable specs for moving a solid's corners and edges (the
//! solid-corner-move one-pager): faces fold where they leave their plane,
//! the solid stays watertight, a drag through itself refuses, and the move
//! is one undo step.

use kernel::math::{Plane, Point3, Vec3};
use kernel::shape_error::ShapeError;
use kernel::sketch::Profile;
use kernel::topo::{Object, WatertightState};
use kernel::{Document, DocumentError, ObjectId};
use proptest::prelude::*;

fn xy_plane() -> Plane {
    Plane::from_point_normal(Point3::ORIGIN, Vec3::new(0.0, 0.0, 1.0)).unwrap()
}

/// A box `[0, 2] × [0, 1] × [0, 1]`.
fn box_object() -> Object {
    let p = Profile::new(
        xy_plane(),
        vec![
            Point3::new(0.0, 0.0, 0.0),
            Point3::new(2.0, 0.0, 0.0),
            Point3::new(2.0, 1.0, 0.0),
            Point3::new(0.0, 1.0, 0.0),
        ],
        vec![],
    )
    .unwrap();
    Object::from_extrusion(&p, 1.0).unwrap()
}

fn volume(o: &Object) -> f64 {
    let mut v = 0.0;
    for f in o.faces().values() {
        for lid in std::iter::once(f.outer_loop).chain(f.inner_loops.iter().copied()) {
            let p: Vec<Vec3> = o.loop_positions(lid).map(|q| q.to_vec()).collect();
            for k in 1..p.len() - 1 {
                v += p[0].dot(p[k].cross(p[k + 1]));
            }
        }
    }
    v / 6.0
}

fn assert_solid(o: &Object) {
    o.validate().unwrap();
    assert_eq!(o.watertight(), WatertightState::Watertight);
    assert!(volume(o) > 0.0);
}

fn moved(o: &Object, points: &[Point3], delta: Vec3) -> Result<Object, ShapeError> {
    let ids = o.vertices_at(points).expect("points are corners");
    o.moved_vertices(&ids, delta)
}

/// The edge between `a` and `b`, if the object has one: its soft flag.
fn edge_soft(o: &Object, a: Point3, b: Point3) -> Option<bool> {
    let near = |p: Point3, q: Point3| (p - q).length() < 1e-9;
    o.edges().iter().find_map(|(_, e)| {
        let h = &o.half_edges()[e.half_edge];
        let from = o.vertices()[h.origin].position;
        let twin = e.twin_half_edge?;
        let to = o.vertices()[o.half_edges()[twin].origin].position;
        ((near(from, a) && near(to, b)) || (near(from, b) && near(to, a))).then_some(e.soft)
    })
}

const TOP: Point3 = Point3 {
    x: 2.0,
    y: 1.0,
    z: 1.0,
};

#[test]
fn a_raised_top_corner_folds_the_top_along_its_neighbours_diagonal() {
    let o = box_object();
    let out = moved(&o, &[TOP], Vec3::new(0.0, 0.0, 0.5)).unwrap();
    assert_solid(&out);
    // The two side faces at the corner stay planar (the corner moves within
    // them); the top folds into two triangles.
    assert_eq!(out.faces().len(), 7);
    let fold = edge_soft(&out, Point3::new(2.0, 0.0, 1.0), Point3::new(0.0, 1.0, 1.0));
    assert_eq!(
        fold,
        Some(false),
        "the fold is a hard edge between the corner's neighbours"
    );
    // The added tetrahedron: a third of base (half the top) times height.
    let added = (2.0 * 1.0 / 2.0) * 0.5 / 3.0;
    assert!(
        (volume(&out) - (2.0 + added)).abs() < 1e-9,
        "{}",
        volume(&out)
    );
}

#[test]
fn a_raised_top_edge_tilts_the_top_without_a_fold() {
    let o = box_object();
    let edge = [Point3::new(2.0, 0.0, 1.0), TOP];
    let out = moved(&o, &edge, Vec3::new(0.0, 0.0, 0.5)).unwrap();
    assert_solid(&out);
    assert_eq!(out.faces().len(), 6, "the top stays one (tilted) face");
    // A shed: the box plus a wedge of half the raise.
    assert!((volume(&out) - (2.0 + 2.0 * 1.0 * 0.5 / 2.0)).abs() < 1e-9);
}

#[test]
fn an_edge_moved_within_its_faces_splits_nothing() {
    let o = box_object();
    let edge = [Point3::new(2.0, 0.0, 1.0), TOP];
    let out = moved(&o, &edge, Vec3::new(0.3, 0.0, 0.0)).unwrap();
    assert_solid(&out);
    assert_eq!(out.faces().len(), 6);
}

#[test]
fn a_middle_ridge_lifted_makes_a_roof() {
    // A box whose top carries a ridge line across the middle: lifting it
    // folds the top into two roof planes, the SketchUp way.
    let p = Profile::new(
        xy_plane(),
        vec![
            Point3::new(0.0, 0.0, 0.0),
            Point3::new(1.0, 0.0, 0.0),
            Point3::new(2.0, 0.0, 0.0),
            Point3::new(2.0, 1.0, 0.0),
            Point3::new(1.0, 1.0, 0.0),
            Point3::new(0.0, 1.0, 0.0),
        ],
        vec![],
    )
    .unwrap();
    let o = Object::from_extrusion(&p, 1.0).unwrap();
    let ridge = [Point3::new(1.0, 0.0, 1.0), Point3::new(1.0, 1.0, 1.0)];
    let out = moved(&o, &ridge, Vec3::new(0.0, 0.0, 0.6)).unwrap();
    assert_solid(&out);
    // Gable ends gain the ridge point (still planar); the top becomes two
    // roof planes.
    let tilted = out
        .faces()
        .values()
        .filter(|f| {
            let n = f.plane.normal();
            n.z > 0.1 && n.z < 0.99
        })
        .count();
    assert_eq!(tilted, 2, "two roof planes");
    assert!((volume(&out) - (2.0 + 2.0 * 0.6 / 2.0)).abs() < 1e-9);
}

#[test]
fn a_corner_dragged_through_the_opposite_face_refuses() {
    let o = box_object();
    let r = moved(&o, &[TOP], Vec3::new(-1.0, 0.0, -2.5));
    assert_eq!(r.unwrap_err(), ShapeError::SolidMoveSelfIntersects);
}

#[test]
fn a_corner_moved_onto_its_neighbour_merges_with_it() {
    let o = box_object();
    let out = moved(&o, &[TOP], Vec3::new(0.0, -1.0, 0.0)).unwrap();
    assert_solid(&out);
    assert_eq!(out.vertices().len(), 7, "the two corners became one");
}

#[test]
fn a_move_under_the_making_tolerance_changes_nothing() {
    let o = box_object();
    let out = moved(&o, &[TOP], Vec3::new(0.0, 0.0, 1e-6)).unwrap();
    assert_eq!(out.faces().len(), o.faces().len());
    assert!((volume(&out) - volume(&o)).abs() < 1e-12);
}

#[test]
fn the_same_move_builds_the_same_solid() {
    let o = box_object();
    let a = moved(&o, &[TOP], Vec3::new(0.2, 0.1, 0.4)).unwrap();
    let b = moved(&o, &[TOP], Vec3::new(0.2, 0.1, 0.4)).unwrap();
    let pos = |o: &Object| -> Vec<[u64; 3]> {
        o.vertices()
            .values()
            .map(|v| {
                [
                    v.position.x.to_bits(),
                    v.position.y.to_bits(),
                    v.position.z.to_bits(),
                ]
            })
            .collect()
    };
    assert_eq!(pos(&a), pos(&b));
    assert_eq!(a.faces().len(), b.faces().len());
}

fn build_box(doc: &mut Document) -> ObjectId {
    let s = doc.add_sketch(xy_plane());
    doc.begin_sketch_gesture(s).unwrap();
    {
        let sk = doc.sketch_mut(s).unwrap();
        let c = [(0.0, 0.0), (2.0, 0.0), (2.0, 1.0), (0.0, 1.0)];
        for i in 0..4 {
            let (a, b) = (c[i], c[(i + 1) % 4]);
            sk.add_segment(Point3::new(a.0, a.1, 0.0), Point3::new(b.0, b.1, 0.0))
                .unwrap();
        }
    }
    doc.end_sketch_gesture(s).unwrap();
    let r = doc.extrudable_regions(s).unwrap()[0];
    doc.extrude_region(s, r, 1.0).unwrap().0
}

#[test]
fn the_document_move_is_one_undo_step_and_matches_its_preview() {
    let mut doc = Document::new();
    let o = build_box(&mut doc);
    let before = doc.state_hash();
    let delta = Vec3::new(0.0, 0.0, 0.5);
    let preview = doc.move_solid_vertices_preview(o, &[TOP], delta).unwrap();
    let change = doc.move_solid_vertices(o, &[TOP], delta).unwrap();
    assert_eq!(change.objects_touched, vec![o]);
    let now = doc.object(o).unwrap();
    assert_eq!(now.faces().len(), preview.faces().len());
    assert!((volume(now) - volume(&preview)).abs() < 1e-12);
    doc.undo().unwrap();
    assert_eq!(doc.state_hash(), before);
    doc.redo().unwrap();
    assert_eq!(doc.object(o).unwrap().faces().len(), 7);
}

#[test]
fn a_point_that_is_no_corner_selects_nothing() {
    let mut doc = Document::new();
    let o = build_box(&mut doc);
    let r = doc.move_solid_vertices(o, &[Point3::new(1.0, 0.5, 1.0)], Vec3::new(0.0, 0.0, 1.0));
    assert_eq!(r.unwrap_err(), DocumentError::EmptySelection);
}

#[test]
fn a_refused_move_leaves_the_document_untouched() {
    let mut doc = Document::new();
    let o = build_box(&mut doc);
    let before = doc.state_hash();
    let r = doc.move_solid_vertices(o, &[TOP], Vec3::new(-1.0, 0.0, -2.5));
    assert_eq!(
        r.unwrap_err(),
        DocumentError::Shape(ShapeError::SolidMoveSelfIntersects)
    );
    assert_eq!(doc.state_hash(), before);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Any corner or edge of a box moved a little stays a valid solid, or
    /// refuses as passing through itself: never invalid topology.
    #[test]
    fn small_moves_stay_watertight(
        corner in 0usize..8,
        with_next in any::<bool>(),
        dx in -0.4f64..0.4, dy in -0.4f64..0.4, dz in -0.4f64..0.4,
    ) {
        let o = box_object();
        let corners: Vec<Point3> = o.vertices().values().map(|v| v.position).collect();
        let mut points = vec![corners[corner]];
        if with_next {
            // An edge: the corner and one of its neighbours along x.
            let c = corners[corner];
            let other = Point3::new(2.0 - c.x, c.y, c.z);
            points.push(other);
        }
        match moved(&o, &points, Vec3::new(dx, dy, dz)) {
            Ok(out) => {
                prop_assert!(out.validate().is_ok());
                prop_assert_eq!(out.watertight(), WatertightState::Watertight);
                prop_assert!(volume(&out) > 0.0);
            }
            Err(e) => prop_assert_eq!(e, ShapeError::SolidMoveSelfIntersects),
        }
    }
}
