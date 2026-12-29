//! Executable specs for opening a component placed at an UNEVEN scale (a
//! stretch, or the shear a turned part takes inside a stretched one).
//!
//! The contract under test:
//! - such a placement opens, edits and closes like any other, nested or
//!   not, and every placement shows the edit;
//! - a part the edit did not touch comes back bit for bit, circles
//!   included;
//! - a part the edit touched keeps its circle and surface claims wherever
//!   its geometry still is the claimed one at definition scale (painted,
//!   moved, a cylinder pushed along its axis);
//! - what was drawn round where the person sees it is an ellipse at
//!   definition scale: it keeps its facets and its smooth shading and
//!   drops the claim;
//! - undo and redo across the close are exact, claims included;
//! - only a pose that cannot carry the parts at all still refuses, typed,
//!   with the document untouched.

use kernel::trig;
use kernel::{
    ComponentId, CurveGeom, Document, DocumentError, EdgeSmoothness, InstanceId, KernelOp,
    Material, NodeId, Object, ObjectId, Plane, Point3, Rgba8, SketchId, SurfaceRef, Transform,
    Vec3, WatertightState,
};

// ----------------------------------------------------------------- helpers

fn plane_at(z: f64) -> Plane {
    Plane::from_polygon(&[
        Point3::new(0.0, 0.0, z),
        Point3::new(1.0, 0.0, z),
        Point3::new(0.0, 1.0, z),
    ])
    .expect("a level plane")
}

fn add_box(doc: &mut Document, x: f64) -> ObjectId {
    let s = doc.add_sketch(plane_at(0.0));
    let c =
        [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)].map(|(u, v)| Point3::new(x + u, v, 0.0));
    let sk = doc.sketch_mut(s).expect("live");
    for i in 0..4 {
        sk.add_segment(c[i], c[(i + 1) % 4]).expect("side");
    }
    let region = doc.extrudable_regions(s).expect("live")[0];
    doc.extrude_region(s, region, 1.0).expect("box").0
}

/// Draws a 24-sided circle claiming its true circle, returning its sketch.
fn draw_circle(doc: &mut Document, center: Point3, radius: f64) -> SketchId {
    let s = doc.add_sketch(plane_at(center.z));
    // A recorded gesture, as every tool draws.
    doc.begin_sketch_gesture(s).expect("gesture");
    let sk = doc.sketch_mut(s).expect("live");
    sk.begin_curve_with(CurveGeom { center, radius })
        .expect("circle");
    let pt = |i: usize| {
        let a = (i % 24) as f64 / 24.0 * std::f64::consts::TAU;
        Point3::new(
            center.x + radius * trig::cos(a),
            center.y + radius * trig::sin(a),
            center.z,
        )
    };
    for i in 0..24 {
        sk.add_segment(pt(i), pt(i + 1)).expect("chord");
    }
    sk.end_curve();
    doc.end_sketch_gesture(s).expect("recorded");
    s
}

fn add_cylinder(doc: &mut Document, x: f64) -> ObjectId {
    let s = draw_circle(doc, Point3::new(x, 0.5, 0.0), 0.5);
    let region = doc.extrudable_regions(s).expect("live")[0];
    doc.extrude_region(s, region, 1.0).expect("cylinder").0
}

/// A box at x 0..1 and a cylinder of radius 0.5 at x 3, one component,
/// placed once at `pose` and once plainly at x + 20.
fn box_and_cylinder(
    doc: &mut Document,
    pose: &Transform,
) -> (ComponentId, InstanceId, InstanceId, ObjectId, ObjectId) {
    let b = add_box(doc, 0.0);
    let c = add_cylinder(doc, 3.0);
    let (comp, inst, _) = doc
        .make_component(&[NodeId::Object(b), NodeId::Object(c)])
        .expect("component");
    let (plain, _) = doc
        .place_instance(comp, Transform::translation(Vec3::new(20.0, 0.0, 0.0)))
        .expect("a plain placement");
    doc.transform_instance(inst, pose).expect("pose");
    (comp, inst, plain, b, c)
}

fn stretch() -> Transform {
    Transform::scale(Vec3::new(3.0, 1.0, 2.0))
        .then(&Transform::rotation(Vec3::new(0.0, 0.0, 1.0), 0.4).expect("axis"))
        .then(&Transform::translation(Vec3::new(-2.0, 7.0, 1.0)))
}

fn walls(o: &Object) -> usize {
    o.faces()
        .values()
        .filter(|f| matches!(f.surface, Some(SurfaceRef::Cylinder { .. })))
        .count()
}

fn round_edges(o: &Object) -> usize {
    o.edges().values().filter(|e| e.curve.is_some()).count()
}

fn seams(o: &Object) -> usize {
    o.edges()
        .keys()
        .filter(|&e| o.edge_smoothness(e) == EdgeSmoothness::Seam)
        .count()
}

fn soft(o: &Object) -> usize {
    o.edges().values().filter(|e| e.soft).count()
}

fn top_face(o: &Object) -> kernel::FaceId {
    o.faces()
        .iter()
        .max_by(|(_, a), (_, b)| a.plane.normal().z.total_cmp(&b.plane.normal().z))
        .map(|(id, _)| id)
        .expect("a face")
}

fn top_z(o: &Object) -> f64 {
    o.vertices()
        .values()
        .map(|v| v.position.z)
        .fold(f64::MIN, f64::max)
}

fn sound(doc: &Document, o: ObjectId) {
    let o = doc.object(o).expect("live");
    assert!(o.validate().is_ok(), "{:?}", o.validate());
    assert_eq!(o.watertight(), WatertightState::Watertight);
    assert!(o.signed_volume() > 0.0);
}

fn reopens(doc: &Document) {
    let bytes = doc.save();
    let back = Document::load(&bytes).expect("reopens");
    assert_eq!(back.save(), bytes, "the reopened file saves the same");
}

/// Undoes to the depth `to` and redoes everything, holding the bytes
/// written at every depth on the way down to those on the way up.
fn walk_back_and_forth(doc: &mut Document, to: usize) {
    let mut seen = vec![doc.save_for_persistence()];
    while doc.undo_depth() > to {
        doc.undo().expect("undo");
        seen.push(doc.save_for_persistence());
    }
    seen.pop();
    while let Some(want) = seen.pop() {
        doc.redo().expect("redo");
        assert!(
            doc.save_for_persistence() == want,
            "redo to depth {} is exact",
            doc.undo_depth()
        );
    }
}

// ------------------------------------------------------------------- specs

/// Opened and closed with nothing done, the definition is bit for bit what
/// it was; open, the parts stand where the placement shows them.
#[test]
fn an_uneven_placement_opens_and_closes_without_a_trace() {
    let mut doc = Document::new();
    let pose = stretch();
    let (_, inst, _, b, c) = box_and_cylinder(&mut doc, &pose);
    let before = doc.save();
    let local: Vec<Point3> = doc
        .object(b)
        .unwrap()
        .vertices()
        .values()
        .map(|v| v.position)
        .collect();

    doc.open_explode_session(inst).expect("opens");
    let world: Vec<Point3> = doc
        .object(b)
        .unwrap()
        .vertices()
        .values()
        .map(|v| v.position)
        .collect();
    for (l, w) in local.iter().zip(&world) {
        assert!(pose.apply_point(*l).approx_eq(*w, 1e-12));
    }
    for o in [b, c] {
        sound(&doc, o);
    }
    // An ellipse is no circle: the claim rests, the shading does not.
    let open = doc.object(c).unwrap();
    assert_eq!((walls(open), round_edges(open)), (0, 0));
    assert_eq!(seams(open), 24, "the wall still shades smooth");

    doc.close_explode_session().expect("closes");
    assert!(doc.save() == before, "nothing changed");
}

/// Editing one part leaves the other bit for bit as it was, circle claims
/// included, and every placement shows the edit at its own scale.
#[test]
fn an_edit_lands_at_definition_scale_and_leaves_the_other_part_exact() {
    let mut doc = Document::new();
    let (_, inst, _, b, c) = box_and_cylinder(&mut doc, &stretch());
    let cylinder = doc.object(c).unwrap().clone();
    let depth = doc.undo_depth();

    doc.open_explode_session(inst).expect("opens");
    let face = top_face(doc.object(b).unwrap());
    doc.apply_object_op(
        b,
        KernelOp::PushPull {
            face,
            distance: 0.5,
        },
    )
    .expect("push");
    doc.close_explode_session().expect("closes");

    // 0.5 m where the height is doubled is 0.25 m in the definition.
    assert!((top_z(doc.object(b).unwrap()) - 1.25).abs() < 1e-12);
    sound(&doc, b);
    let after = doc.object(c).unwrap();
    assert_eq!(after.vertices().len(), cylinder.vertices().len());
    for (id, v) in cylinder.vertices().iter() {
        assert_eq!(after.vertices()[id].position, v.position, "bit for bit");
    }
    assert_eq!(walls(after), walls(&cylinder));
    assert_eq!(round_edges(after), round_edges(&cylinder));
    assert_eq!(soft(after), soft(&cylinder));
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// Painting a round part, or moving it, does not cost it its circles.
#[test]
fn a_painted_and_a_moved_cylinder_stay_round() {
    let mut doc = Document::new();
    let (_, inst, _, _, c) = box_and_cylinder(&mut doc, &stretch());
    let before = doc.object(c).unwrap().clone();
    let red = doc.add_material(Material::solid("Red", Rgba8::rgb(200, 0, 0)));
    let depth = doc.undo_depth();

    doc.open_explode_session(inst).expect("opens");
    let face = top_face(doc.object(c).unwrap());
    doc.paint_face(c, face, Some(red)).expect("paint");
    doc.close_explode_session().expect("closes");
    let painted = doc.object(c).unwrap();
    assert_eq!(painted.faces()[face].material, Some(red));
    assert_eq!(walls(painted), walls(&before));
    assert_eq!(round_edges(painted), round_edges(&before));
    assert_eq!(soft(painted), soft(&before), "no seam was marked for good");
    sound(&doc, c);

    doc.open_explode_session(inst).expect("opens again");
    doc.transform_object(c, &Transform::translation(Vec3::new(0.3, 1.0, 4.0)))
        .expect("move");
    doc.close_explode_session().expect("closes again");
    let moved = doc.object(c).unwrap();
    assert_eq!(walls(moved), walls(&before));
    assert_eq!(round_edges(moved), round_edges(&before));
    assert_eq!(soft(moved), soft(&before));
    assert!((top_z(moved) - 3.0).abs() < 1e-12, "4 m up is 2 m here");
    sound(&doc, c);
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// A cylinder pushed taller is still a cylinder: its wall keeps the claim.
#[test]
fn a_cylinder_pushed_along_its_axis_keeps_its_wall() {
    let mut doc = Document::new();
    let (_, inst, _, _, c) = box_and_cylinder(&mut doc, &stretch());
    let before = walls(doc.object(c).unwrap());
    let depth = doc.undo_depth();
    doc.open_explode_session(inst).expect("opens");
    let face = top_face(doc.object(c).unwrap());
    doc.apply_object_op(
        c,
        KernelOp::PushPull {
            face,
            distance: 1.0,
        },
    )
    .expect("push");
    doc.close_explode_session().expect("closes");
    let after = doc.object(c).unwrap();
    assert!((top_z(after) - 1.5).abs() < 1e-12);
    assert_eq!(walls(after), before);
    assert_eq!(seams(after), 24);
    sound(&doc, c);
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// A cylinder scaled out of round inside the edit gives its claim up, and
/// stays smooth.
#[test]
fn a_cylinder_made_oval_in_the_edit_drops_its_claims() {
    let mut doc = Document::new();
    let (_, inst, _, _, c) = box_and_cylinder(&mut doc, &stretch());
    let depth = doc.undo_depth();
    doc.open_explode_session(inst).expect("opens");
    doc.transform_object(c, &Transform::scale(Vec3::new(1.5, 1.0, 1.0)))
        .expect("scale");
    doc.close_explode_session().expect("closes");
    let after = doc.object(c).unwrap();
    assert_eq!((walls(after), round_edges(after)), (0, 0));
    assert_eq!(seams(after), 24);
    sound(&doc, c);
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// What is drawn round in the edit is an ellipse in the definition: facets
/// and smooth shading stay, the claim goes. Undoing the close brings the
/// round part back round, exactly.
#[test]
fn a_cylinder_built_in_the_edit_folds_in_smooth_and_undoes_round() {
    let mut doc = Document::new();
    let (comp, inst, plain, _, _) = box_and_cylinder(&mut doc, &stretch());
    let depth = doc.undo_depth();
    doc.open_explode_session(inst).expect("opens");
    let new = add_cylinder(&mut doc, 40.0);
    let loose = draw_circle(&mut doc, Point3::new(50.0, 0.0, 0.0), 2.0);
    let built = doc.object(new).unwrap().clone();
    let drawn = doc.sketch(loose).unwrap().clone();
    let inside = doc.state_hash();
    assert_eq!(walls(&built), 24);

    doc.close_explode_session().expect("closes");
    assert!(doc.def_members(comp).unwrap().contains(&new));
    let folded = doc.object(new).unwrap();
    assert_eq!((walls(folded), round_edges(folded)), (0, 0));
    assert_eq!(seams(folded), 24);
    sound(&doc, new);
    // Seen through the placement it was drawn in, it stands where it was.
    let pose = doc.instance_pose(inst).unwrap();
    for (id, v) in built.vertices().iter() {
        let shown = pose.apply_point(folded.vertices()[id].position);
        assert!(shown.approx_eq(v.position, 1e-9));
    }
    assert!(doc.instance_pose(plain).is_some());
    reopens(&doc);

    doc.undo().expect("undo the close");
    assert_eq!(walls(doc.object(new).unwrap()), 24);
    assert!(*doc.sketch(loose).unwrap() == drawn, "the circle is back");
    assert_eq!(doc.state_hash(), inside, "exactly the state of the edit");
    doc.redo().expect("redo the close");
    walk_back_and_forth(&mut doc, depth);
}

/// A circle drawn in the definition survives an edit beside it.
#[test]
fn the_definitions_own_circle_survives_the_edit() {
    let mut doc = Document::new();
    let b = add_box(&mut doc, 0.0);
    let (_, inst, _) = doc.make_component(&[NodeId::Object(b)]).expect("component");
    doc.open_explode_session(inst).expect("open");
    let circle = draw_circle(&mut doc, Point3::new(5.0, 5.0, 0.0), 1.0);
    doc.close_explode_session().expect("close");
    let drawn = doc.sketch(circle).unwrap().clone();
    doc.transform_instance(inst, &stretch()).expect("stretch");
    let depth = doc.undo_depth();

    doc.open_explode_session(inst).expect("opens");
    doc.delete_node(NodeId::Object(b)).expect("delete the box");
    doc.close_explode_session().expect("closes");
    assert!(*doc.sketch(circle).unwrap() == drawn);

    let pose = doc.instance_pose(inst).unwrap();
    // Drawn into, the sketch is folded back, and the circle it already had
    // is a circle still.
    doc.open_explode_session(inst).expect("opens again");
    let at = |x, y| pose.apply_point(Point3::new(x, y, 0.0));
    let (p, q) = (at(8.0, 8.0), at(9.0, 8.0));
    doc.begin_sketch_gesture(circle).expect("gesture");
    doc.sketch_mut(circle)
        .expect("live")
        .add_segment(p, q)
        .expect("a line beside it");
    doc.end_sketch_gesture(circle).expect("recorded");
    doc.close_explode_session().expect("closes again");
    let sk = doc.sketch(circle).unwrap();
    let rims = sk.curve_rims();
    assert_eq!(rims.len(), 1, "the circle is claimed again");
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// A turned component inside a stretched one stands sheared in the open
/// edit. It opens in turn, and both closes fold exactly.
#[test]
fn a_turned_part_inside_a_stretched_component_opens_too() {
    let mut doc = Document::new();
    let b = add_box(&mut doc, 0.0);
    let (inner_def, inner, _) = doc.make_component(&[NodeId::Object(b)]).expect("inner");
    let c = add_cylinder(&mut doc, 3.0);
    doc.transform_instance(
        inner,
        &Transform::rotation(Vec3::new(1.0, 2.0, 3.0), 0.7).expect("axis"),
    )
    .expect("turn");
    let (_, outer, _) = doc
        .make_component(&[NodeId::Instance(inner), NodeId::Object(c)])
        .expect("outer");
    doc.transform_instance(outer, &stretch()).expect("stretch");
    let inner_pose = doc.instance_pose(inner).unwrap();
    let depth = doc.undo_depth();
    let before = doc.save();

    doc.open_explode_session(outer).expect("the outer opens");
    let sheared = doc.instance_pose(inner).unwrap();
    assert!(sheared.similarity_scale().is_none());
    doc.open_explode_session(inner).expect("the inner opens");
    let face = top_face(doc.object(b).unwrap());
    doc.apply_object_op(
        b,
        KernelOp::PushPull {
            face,
            distance: 0.4,
        },
    )
    .expect("push");
    sound(&doc, b);
    // A save now writes what the two closes would.
    let mid = doc.save_for_persistence();
    doc.close_explode_session().expect("the inner closes");
    doc.close_explode_session().expect("the outer closes");
    assert!(doc.save() == mid);
    assert_eq!(doc.instance_pose(inner), Some(inner_pose), "bit for bit");
    assert_eq!(doc.def_members(inner_def).unwrap(), vec![b]);
    sound(&doc, b);
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
    while doc.undo_depth() > depth {
        doc.undo().expect("undo");
    }
    assert!(doc.save() == before, "all the way back");
}

/// An uneven mirror opens as well: outward faces, watertight, and the edit
/// folds back.
#[test]
fn an_uneven_mirror_opens() {
    let mut doc = Document::new();
    let pose = Transform::scale(Vec3::new(-2.0, 1.0, 0.5));
    let (_, inst, _, b, c) = box_and_cylinder(&mut doc, &pose);
    let before = doc.object(c).unwrap().clone();
    let depth = doc.undo_depth();
    doc.open_explode_session(inst).expect("opens");
    for o in [b, c] {
        sound(&doc, o);
        doc.transform_object(o, &Transform::translation(Vec3::new(1.0, 0.0, 0.0)))
            .expect("move");
    }
    doc.close_explode_session().expect("closes");
    for o in [b, c] {
        sound(&doc, o);
    }
    let after = doc.object(c).unwrap();
    assert_eq!(walls(after), walls(&before));
    for (id, v) in before.vertices().iter() {
        let want = v.position + Vec3::new(-0.5, 0.0, 0.0);
        assert!(after.vertices()[id].position.approx_eq(want, 1e-12));
    }
    reopens(&doc);
    walk_back_and_forth(&mut doc, depth);
}

/// A placement squeezed until its parts have no thickness left to keep a
/// face cannot stand as solids: refused typed, the document untouched.
#[test]
fn a_placement_too_flat_for_its_parts_still_refuses() {
    let mut doc = Document::new();
    let (_, inst, _, _, _) =
        box_and_cylinder(&mut doc, &Transform::scale(Vec3::new(1.0, 1.0, 2e-12)));
    let before = doc.save();
    assert_eq!(
        doc.open_explode_session(inst).unwrap_err(),
        DocumentError::ExplodeSessionPoseUnsupported
    );
    assert!(doc.session_stack().is_empty());
    assert!(doc.save() == before);
}
