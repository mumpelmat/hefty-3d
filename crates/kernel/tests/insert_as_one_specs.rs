//! Executable specs for [`Document::insert_document_as_one`]: a file brought
//! into the open model as one thing (File ▸ Import).
//!
//! The contract under test:
//! - several top-level nodes, or any loose drawing, arrive in one new named
//!   group that holds the drawing; a lone node arrives as itself;
//! - nothing already in the document changes, a face the incoming drawing
//!   lies on included;
//! - a definition whose name and content equal a live one is placed, not
//!   copied; an edited or renamed one is copied;
//! - one undo step: undo restores the exact prior state hash, redo the
//!   exact later one, and the result survives a save and a load;
//! - a refusal leaves the document as it was.

use kernel::{
    Document, DocumentError, NodeId, ObjectId, Plane, Point3, SketchId, Transform, Vec3,
    WatertightState,
};
use proptest::prelude::*;

fn ground() -> Plane {
    Plane::from_point_normal(Point3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0)).unwrap()
}

/// A box `h` tall on the unit square at `x`.
fn boxed(doc: &mut Document, x: f64, h: f64) -> ObjectId {
    let s = doc.add_sketch(ground());
    let p = |dx: f64, dy: f64| Point3::new(x + dx, dy, 0.0);
    let c = [p(0.0, 0.0), p(1.0, 0.0), p(1.0, 1.0), p(0.0, 1.0)];
    let sk = doc.sketch_mut(s).unwrap();
    for i in 0..4 {
        sk.add_segment(c[i], c[(i + 1) % 4]).unwrap();
    }
    let region = doc.extrudable_regions(s).unwrap()[0];
    doc.extrude_region(s, region, h).unwrap().0
}

/// A free line on the ground through the middle of the box at `x`.
fn line(doc: &mut Document, x: f64) -> SketchId {
    let s = doc.add_sketch(ground());
    doc.sketch_mut(s)
        .unwrap()
        .add_segment(
            Point3::new(x - 0.5, 0.5, 0.0),
            Point3::new(x + 1.5, 0.5, 0.0),
        )
        .unwrap();
    s
}

fn shift(x: f64) -> Transform {
    Transform::translation(Vec3::new(x, 0.0, 0.0))
}

/// An item whose world is one placement of a component named `name`, a box
/// `h` tall.
fn part_item(name: &str, h: f64) -> Document {
    let mut item = Document::new();
    let o = boxed(&mut item, 0.0, h);
    let (c, _, _) = item.make_component(&[NodeId::Object(o)]).unwrap();
    item.set_component_name(c, Some(name.to_string())).unwrap();
    item
}

fn reload(doc: &Document) -> Document {
    Document::load(&doc.save()).expect("a saved document loads")
}

#[test]
fn several_parts_and_loose_drawing_arrive_as_one_named_group() {
    let mut item = Document::new();
    boxed(&mut item, 0.0, 1.0);
    boxed(&mut item, 3.0, 2.0);
    line(&mut item, 6.0);

    let mut doc = Document::new();
    let (report, change) = doc
        .insert_document_as_one(&item, &shift(10.0), "house")
        .unwrap();
    let [NodeId::Group(g)] = report.roots.as_slice() else {
        panic!("one group: {:?}", report.roots);
    };
    assert_eq!(doc.group_name(*g), Some("house"));
    assert_eq!(doc.group_members(*g).unwrap().len(), 2);
    let held = doc.group_member_sketches(*g);
    assert_eq!(held.len(), 1);
    let xs: Vec<f64> = doc
        .sketch(held[0])
        .unwrap()
        .vertices()
        .values()
        .map(|v| v.position.x)
        .collect();
    assert!(xs.iter().all(|x| *x > 15.0), "the drawing is posed: {xs:?}");
    assert_eq!(report.world_sketches_skipped, 0);
    assert!(change.groups_touched.contains(g));
    assert_eq!(doc.top_level_nodes(), vec![NodeId::Group(*g)]);
}

#[test]
fn a_lone_node_arrives_as_itself() {
    let mut item = Document::new();
    boxed(&mut item, 0.0, 1.0);
    let mut doc = Document::new();
    let (report, _) = doc
        .insert_document_as_one(&item, &shift(0.0), "box")
        .unwrap();
    assert!(matches!(report.roots.as_slice(), [NodeId::Object(_)]));
    assert!(doc.group_ids().is_empty());
}

#[test]
fn drawing_alone_arrives_as_a_group_that_survives_a_save() {
    let mut item = Document::new();
    line(&mut item, 0.0);
    let mut doc = Document::new();
    let (report, _) = doc
        .insert_document_as_one(&item, &shift(0.0), "plan")
        .unwrap();
    let [NodeId::Group(g)] = report.roots.as_slice() else {
        panic!("one group: {:?}", report.roots);
    };
    assert_eq!(doc.group_member_sketches(*g).len(), 1);
    let back = reload(&doc);
    assert_eq!(back.group_ids().len(), 1);
    assert_eq!(back.sketch_ids().len(), 1);
}

#[test]
fn drawing_on_a_face_of_the_open_model_leaves_that_face_alone() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let faces = doc.object(o).unwrap().faces().len();
    let mut item = Document::new();
    line(&mut item, 0.0);
    doc.insert_document_as_one(&item, &Transform::IDENTITY, "plan")
        .unwrap();
    assert_eq!(doc.object(o).unwrap().faces().len(), faces);
}

#[test]
fn an_equal_definition_is_placed_not_copied() {
    let item = part_item("Leg", 1.0);
    let mut doc = Document::new();
    let (first, _) = doc
        .insert_document_as_one(&item, &shift(0.0), "leg")
        .unwrap();
    assert_eq!((first.definitions_added, first.definitions_reused), (1, 0));
    let (again, _) = doc
        .insert_document_as_one(&item, &shift(3.0), "leg")
        .unwrap();
    assert_eq!((again.definitions_added, again.definitions_reused), (0, 1));
    assert_eq!(doc.component_ids().len(), 1);
    assert_eq!(doc.top_level_nodes().len(), 2);
}

#[test]
fn a_definition_of_another_name_or_content_is_copied() {
    let mut doc = Document::new();
    let place = |doc: &mut Document, item: &Document| {
        doc.insert_document_as_one(item, &shift(0.0), "leg")
            .unwrap()
            .0
    };
    place(&mut doc, &part_item("Leg", 1.0));
    assert_eq!(
        place(&mut doc, &part_item("Foot", 1.0)).definitions_added,
        1
    );
    assert_eq!(place(&mut doc, &part_item("Leg", 2.0)).definitions_added, 1);
    assert_eq!(doc.component_ids().len(), 3);
}

#[test]
fn two_equal_definitions_of_one_file_stay_two() {
    let mut item = Document::new();
    for x in [0.0, 3.0] {
        let o = boxed(&mut item, x, 1.0);
        item.make_component(&[NodeId::Object(o)]).unwrap();
    }
    let mut doc = Document::new();
    let (report, _) = doc
        .insert_document_as_one(&item, &shift(0.0), "legs")
        .unwrap();
    assert_eq!(report.definitions_added, 2);
}

#[test]
fn a_component_session_refuses_it_and_nothing_changes() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let (_, i, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
    doc.open_explode_session(i).unwrap();
    let before = doc.state_hash();
    let refused = doc.insert_document_as_one(&part_item("Leg", 1.0), &shift(0.0), "leg");
    assert!(matches!(refused, Err(DocumentError::ExplodeSessionScope)));
    assert_eq!(doc.state_hash(), before);
}

#[test]
fn inserted_while_a_group_is_open_it_joins_that_group() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let (g, _) = doc.group_nodes(&[NodeId::Object(o)]).unwrap();
    doc.open_group_session(g).unwrap();
    let mut item = Document::new();
    boxed(&mut item, 0.0, 1.0);
    line(&mut item, 4.0);
    doc.insert_document_as_one(&item, &shift(5.0), "in")
        .unwrap();
    doc.close_group_session().unwrap();
    assert_eq!(doc.top_level_nodes(), vec![NodeId::Group(g)]);
    assert_eq!(doc.group_members(g).unwrap().len(), 2);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    /// Whatever the item holds, at any size: every solid stays watertight,
    /// at most one node arrives, one undo restores the exact document, one
    /// redo the exact result, and it survives a save and a load.
    #[test]
    fn it_is_one_thing_and_one_step(
        parts in prop::collection::vec((any::<bool>(), 0.2f64..3.0), 0..4),
        lines in 0usize..3,
        scale in prop::sample::select(vec![0.001, 0.0254, 1.0, 39.37]),
        x in -50.0f64..50.0,
    ) {
        let mut item = Document::new();
        for (i, (component, h)) in parts.iter().enumerate() {
            let o = boxed(&mut item, 3.0 * i as f64, *h);
            if *component {
                item.make_component(&[NodeId::Object(o)]).unwrap();
            }
        }
        for i in 0..lines {
            line(&mut item, 3.0 * i as f64);
        }
        let mut doc = Document::new();
        boxed(&mut doc, 0.0, 1.0);
        let before = doc.state_hash();
        let pose = Transform::from_affine(&[
            scale, 0.0, 0.0, x, 0.0, scale, 0.0, 0.0, 0.0, 0.0, scale, 0.0,
        ]);
        let (report, _) = doc.insert_document_as_one(&item, &pose, "in").unwrap();
        prop_assert!(report.roots.len() <= 1);
        prop_assert_eq!(report.roots.is_empty(), parts.is_empty() && lines == 0);
        for o in doc.visible_object_ids() {
            prop_assert_eq!(doc.object(o).unwrap().watertight(), WatertightState::Watertight);
        }
        let after = doc.state_hash();
        prop_assert_eq!(reload(&doc).state_hash(), reload(&reload(&doc)).state_hash());
        doc.undo().unwrap();
        prop_assert_eq!(doc.state_hash(), before);
        doc.redo().unwrap();
        prop_assert_eq!(doc.state_hash(), after);
    }
}
