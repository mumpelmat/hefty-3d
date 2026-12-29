//! Executable specs for components that always face the camera: the flag
//! and its undo, where a view puts the placements, and the
//! `hefty-faces-camera` feature (HEW_FILE_FORMAT.md §4.4).

use crate::common;

use common::format_scan as raw;
use kernel::{
    ComponentId, Document, FacingView, InstanceId, NodeId, ObjectId, Plane, Point3, Transform, Vec3,
};
use proptest::prelude::*;
use serde_json::Value;

const FEATURE: &str = "hefty-faces-camera";

fn v(x: f64, y: f64, z: f64) -> Vec3 {
    Vec3::new(x, y, z)
}

fn p(x: f64, y: f64, z: f64) -> Point3 {
    Point3::new(x, y, z)
}

fn boxed(doc: &mut Document) -> ObjectId {
    let ground =
        Plane::from_polygon(&[p(0.0, 0.0, 0.0), p(1.0, 0.0, 0.0), p(0.0, 1.0, 0.0)]).unwrap();
    let s = doc.add_sketch(ground);
    let c = [(0.0, 0.0), (1.0, 0.0), (1.0, 0.2), (0.0, 0.2)];
    for i in 0..4 {
        let ((ax, ay), (bx, by)) = (c[i], c[(i + 1) % 4]);
        doc.sketch_mut(s)
            .unwrap()
            .add_segment(p(ax, ay, 0.0), p(bx, by, 0.0))
            .unwrap();
    }
    let r = doc.extrudable_regions(s).unwrap()[0];
    doc.extrude_region(s, r, 1.8).unwrap().0
}

fn figure(doc: &mut Document) -> (ComponentId, InstanceId) {
    let o = boxed(doc);
    let (c, i, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
    (c, i)
}

fn from(eye: Point3) -> FacingView {
    FacingView {
        eye,
        dir: v(-eye.x, -eye.y, -eye.z),
        up: v(0.0, 0.0, 1.0),
        parallel: false,
    }
}

fn close(a: Vec3, b: Vec3) -> bool {
    (a - b).length() < 1e-9
}

/// Where the front of the first placement looks, in the world.
fn front(doc: &Document, i: InstanceId, view: &FacingView) -> Vec3 {
    let pose = doc.facing_placements(i, view)[0].1;
    pose.apply_vector(v(0.0, -1.0, 0.0)).normalized().unwrap()
}

fn manifest(bytes: &[u8]) -> Value {
    let zip = raw::read_zip(bytes).unwrap();
    let entry = zip.iter().find(|(n, _)| n == "manifest.json").unwrap();
    serde_json::from_slice(&entry.1).unwrap()
}

fn with_manifest(bytes: &[u8], patch: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut zip = raw::read_zip(bytes).unwrap();
    let entry = zip.iter_mut().find(|(n, _)| n == "manifest.json").unwrap();
    let mut m: Value = serde_json::from_slice(&entry.1).unwrap();
    patch(&mut m);
    entry.1 = serde_json::to_vec_pretty(&m).unwrap();
    raw::write_zip(&zip)
}

#[test]
fn the_flag_is_one_undo_step_and_setting_it_again_is_none() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    let steps = doc.undo_depth();
    assert!(!doc.component_faces_camera(c));
    let change = doc.set_component_faces_camera(c, true).unwrap();
    assert!(change.instances_touched.contains(&i));
    assert!(doc.component_faces_camera(c) && doc.instance_faces_camera(i));
    doc.set_component_faces_camera(c, true).unwrap();
    assert_eq!(doc.undo_depth(), steps + 1);
    doc.undo().unwrap();
    assert!(!doc.component_faces_camera(c));
    doc.redo().unwrap();
    assert!(doc.component_faces_camera(c));
}

/// The middle of what a placement shows on the ground, in the world.
fn middle(doc: &Document, i: InstanceId, view: &FacingView) -> Point3 {
    let (o, pose) = doc.facing_placements(i, view)[0];
    let pts: Vec<Point3> = doc
        .object(o)
        .unwrap()
        .vertices()
        .values()
        .map(|v| pose.apply_point(v.position))
        .collect();
    let n = pts.len() as f64;
    let sum = |f: fn(&Point3) -> f64| pts.iter().map(f).sum::<f64>() / n;
    p(sum(|q| q.x), sum(|q| q.y), 0.0)
}

/// A component made of something drawn away from the origin of the model
/// keeps that origin as its own. It turns where it stands all the same.
#[test]
fn a_component_drawn_away_from_its_origin_turns_where_it_stands() {
    let mut doc = Document::new();
    let o = boxed(&mut doc);
    doc.transform_object(o, &Transform::translation(v(5.0, -3.0, 0.0)))
        .unwrap();
    let (c, i, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
    doc.set_component_faces_camera(c, true).unwrap();
    for eye in [p(5.5, -9.0, 2.0), p(9.0, 0.0, 5.0), p(0.0, 9.0, 3.0)] {
        let at = middle(&doc, i, &from(eye));
        assert!((at - p(5.5, -2.9, 0.0)).length() < 1e-9, "{at:?}");
        let to = v(eye.x - 5.5, eye.y + 2.9, 0.0).normalized().unwrap();
        assert!(close(front(&doc, i, &from(eye)), to));
        assert_eq!(
            doc.instance_view_pose(i, &from(eye)).unwrap(),
            doc.facing_placements(i, &from(eye))[0].1
        );
    }
    // A placement elsewhere turns about its own middle.
    doc.transform_instance(i, &Transform::translation(v(-20.0, 4.0, 0.0)))
        .unwrap();
    let at = middle(&doc, i, &from(p(1.0, 2.0, 3.0)));
    assert!((at - p(-14.5, 1.1, 0.0)).length() < 1e-9, "{at:?}");
}

/// An origin on, in or close beside the footprint was put there on purpose.
#[test]
fn an_origin_near_the_footprint_stays_the_point_to_turn_about() {
    for (dx, dy) in [(0.0, 0.0), (-0.5, -0.1), (0.0, 0.3), (0.4, 0.0)] {
        let mut doc = Document::new();
        let o = boxed(&mut doc);
        doc.transform_object(o, &Transform::translation(v(dx, dy, 0.0)))
            .unwrap();
        let (c, i, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
        doc.set_component_faces_camera(c, true).unwrap();
        let pose = doc.facing_placements(i, &from(p(7.0, 5.0, 1.0)))[0].1;
        let still = pose.apply_point(Point3::ORIGIN) - Point3::ORIGIN;
        assert!(still.length() < 1e-12, "{dx} {dy}: {still:?}");
    }
}

#[test]
fn the_front_turns_to_the_viewer_and_the_component_stays_upright() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    doc.set_component_faces_camera(c, true).unwrap();
    let saved = doc.instance_pose(i).unwrap();
    for eye in [p(0.0, -9.0, 2.0), p(9.0, 0.0, 5.0), p(0.0, 9.0, -3.0)] {
        let pose = doc.facing_placements(i, &from(eye))[0].1;
        assert!(close(
            front(&doc, i, &from(eye)),
            v(eye.x, eye.y, 0.0).normalized().unwrap()
        ));
        assert!(close(pose.apply_vector(v(0.0, 0.0, 1.0)), v(0.0, 0.0, 1.0)));
    }
    assert_eq!(doc.instance_pose(i).unwrap(), saved);
}

#[test]
fn a_parallel_view_turns_every_copy_alike() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    let (j, _) = doc
        .place_instance(c, Transform::translation(v(40.0, 3.0, 0.0)))
        .unwrap();
    doc.set_component_faces_camera(c, true).unwrap();
    let view = FacingView {
        parallel: true,
        ..from(p(5.0, -5.0, 5.0))
    };
    assert!(close(front(&doc, i, &view), front(&doc, j, &view)));
    let near = from(p(20.0, -1.0, 1.0));
    assert!(!close(front(&doc, i, &near), front(&doc, j, &near)));
}

#[test]
fn seen_from_straight_above_the_front_looks_down_the_screen() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    doc.set_component_faces_camera(c, true).unwrap();
    let top = FacingView {
        eye: p(0.0, 0.0, 9.0),
        dir: v(0.0, 0.0, -1.0),
        up: v(1.0, 0.0, 0.0),
        parallel: true,
    };
    assert!(close(front(&doc, i, &top), v(-1.0, 0.0, 0.0)));
}

#[test]
fn a_nested_figure_turns_inside_a_part_that_does_not() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    let still = boxed(&mut doc);
    let (_, outer, _) = doc
        .make_component(&[NodeId::Instance(i), NodeId::Object(still)])
        .unwrap();
    doc.set_component_faces_camera(c, true).unwrap();
    let def = doc.instance_def(outer).unwrap();
    let pose = doc.instance_pose(outer).unwrap();
    let view = from(p(7.0, 0.0, 1.0));
    let turned = doc.facing_placements(outer, &view);
    let saved = doc.expanded_def_placements(def);
    assert!(doc.instance_faces_camera(outer));
    assert_eq!(doc.instances_facing_camera(), vec![outer]);
    assert_eq!(doc.instance_view_pose(outer, &view), Some(pose));
    assert_eq!(turned.len(), 2);
    for ((o, t), (s, local)) in turned.iter().zip(&saved) {
        assert_eq!(o, s);
        assert_eq!(*t == local.then(&pose), *o == still);
    }
}

#[test]
fn a_figure_open_for_editing_stands_still() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    let (other, _) = doc
        .place_instance(c, Transform::translation(v(4.0, 0.0, 0.0)))
        .unwrap();
    doc.set_component_faces_camera(c, true).unwrap();
    doc.open_explode_session(i).unwrap();
    assert!(!doc.instance_faces_camera(other));
}

#[test]
fn a_copy_made_unique_and_a_saved_file_keep_the_flag() {
    let mut doc = Document::new();
    let (c, i) = figure(&mut doc);
    let plain = doc.save();
    assert!(manifest(&plain).get("features").is_none());
    doc.set_component_faces_camera(c, true).unwrap();
    doc.place_instance(c, Transform::translation(v(2.0, 0.0, 0.0)))
        .unwrap();
    doc.make_unique(i).unwrap();
    assert!(doc.component_faces_camera(doc.instance_def(i).unwrap()));
    let bytes = doc.save();
    let m = manifest(&bytes);
    assert_eq!(m["format_version"], 34);
    assert_eq!(m["features"][FEATURE]["rule"], "keep");
    assert_eq!(m["components"][0]["faces_camera"], true);
    let mut read = Document::load(&bytes).unwrap();
    assert_eq!(read.save(), bytes);
    for id in read.component_ids() {
        assert!(read.component_faces_camera(id));
        read.set_component_faces_camera(id, false).unwrap();
    }
    assert!(manifest(&read.save()).get("features").is_none());
}

#[test]
fn a_value_this_build_cannot_read_is_a_leftover() {
    let mut doc = Document::new();
    let (c, _) = figure(&mut doc);
    doc.set_component_faces_camera(c, true).unwrap();
    let bad = with_manifest(&doc.save(), |m| {
        m["components"][0]["faces_camera"] = Value::from("sideways");
    });
    let read = Document::load(&bad).unwrap();
    assert!(!read.component_faces_camera(read.component_ids()[0]));
    assert_eq!(
        manifest(&read.save())["components"][0]["faces_camera"],
        "sideways"
    );
}

proptest! {
    /// Whatever the placement (moved, tipped, stretched, mirrored) and
    /// wherever the viewer stands: the origin and the axis stay, sizes stay,
    /// and the front looks as nearly at the viewer as turning allows.
    #[test]
    fn turning_keeps_the_origin_the_axis_and_every_length(
        at in prop::array::uniform3(-20.0..20.0f64),
        axis in prop::array::uniform3(-1.0..1.0f64),
        angle in -3.0..3.0f64,
        size in prop::array::uniform3(0.2..4.0f64),
        mirror in any::<bool>(),
        eye in prop::array::uniform3(-50.0..50.0f64),
    ) {
        let axis = v(axis[0], axis[1], axis[2]);
        prop_assume!(axis.length() > 0.1);
        let flip = if mirror { -1.0 } else { 1.0 };
        let pose = Transform::scale(v(size[0] * flip, size[1], size[2]))
            .then(&Transform::rotation(axis, angle).unwrap())
            .then(&Transform::translation(v(at[0], at[1], at[2])));
        let view = from(p(eye[0], eye[1], eye[2]));
        let turned = view.turned(&pose, Point3::ORIGIN);
        let o = Point3::ORIGIN;
        let up = v(0.0, 0.0, 1.0);
        prop_assert!((turned.apply_point(o) - pose.apply_point(o)).length() < 1e-9);
        prop_assert!((turned.apply_vector(up) - pose.apply_vector(up)).length() < 1e-9);
        prop_assert!((turned.determinant() - pose.determinant()).abs() < 1e-6);
        for d in [v(1.0, 0.0, 0.0), v(0.0, 1.0, 0.0), v(1.0, 1.0, 1.0)] {
            let (a, b) = (turned.apply_vector(d).length(), pose.apply_vector(d).length());
            prop_assert!((a - b).abs() < 1e-9);
        }
        let toward = view.eye - pose.apply_point(o);
        let up = pose.apply_vector(up).normalized().unwrap();
        prop_assume!(toward.normalized().unwrap().cross(up).length() > 1e-3);
        let front = turned.apply_vector(v(0.0, -1.0, 0.0));
        prop_assert!(front.cross(toward).dot(up).abs() < 1e-6 * toward.length().max(1.0));
        prop_assert!(front.dot(toward) > 0.0);
        // Turning what already faces the viewer moves nothing.
        let again = view.turned(&turned, Point3::ORIGIN);
        for (x, y) in again.to_affine().iter().zip(turned.to_affine()) {
            prop_assert!((x - y).abs() < 1e-6);
        }
    }
}
