// Test-only: suppress the workspace clippy.toml ban for this integration-test
// crate (no document a user keeps is built here).
#![allow(clippy::disallowed_methods)]

//! "Always face camera" of a component, in a `.skp`: written as SketchUp's
//! own setting, read back from it, and kept right when a file is saved back
//! over its source.

use kernel::{Document, NodeId, Plane, Point3, Transform, Vec3};
use skp_export::{SkpSource, Target, WriteEnv, export, save};
use skpwright::{DefinitionKind, Model, Release};

const TARGETS: [Target; 3] = [
    Target::Release(Release::R2017),
    Target::Release(Release::R2020),
    Target::ByContent,
];

fn env() -> WriteEnv {
    WriteEnv {
        unix_time: 1_800_000_000,
        seed: 11,
    }
}

fn open(bytes: &[u8]) -> (Document, SkpSource) {
    let out = skp_import::import(bytes).unwrap();
    let provenance = out.provenance.clone();
    let mut doc = Document::new();
    let (report, _) = doc.ingest(out.scene, out.textures_missing).unwrap();
    doc.forget_history().unwrap();
    let src = SkpSource::after_open(bytes.to_vec(), &doc, &provenance, &report);
    (doc, src)
}

/// Two components, "Figure" and "Post", of one box each.
fn two_components() -> Document {
    let mut doc = Document::new();
    for (name, x) in [("Figure", 0.0), ("Post", 5.0)] {
        let p = |a: f64, b: f64| Point3::new(a, b, 0.0);
        let plane = Plane::from_polygon(&[p(0., 0.), p(1., 0.), p(0., 1.)]).unwrap();
        let s = doc.add_sketch(plane);
        let c = [p(0., 0.), p(1., 0.), p(1., 0.2), p(0., 0.2)];
        for i in 0..4 {
            doc.sketch_mut(s)
                .unwrap()
                .add_segment(c[i], c[(i + 1) % 4])
                .unwrap();
        }
        let r = doc.extrudable_regions(s).unwrap()[0];
        let (o, ..) = doc.extrude_region(s, r, 1.8).unwrap();
        let (def, i, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
        doc.transform_instance(i, &Transform::translation(Vec3::new(x, 0.0, 0.0)))
            .unwrap();
        doc.set_component_name(def, Some(name.to_string())).unwrap();
    }
    doc
}

fn def(doc: &Document, name: &str) -> kernel::ComponentId {
    doc.component_ids()
        .into_iter()
        .find(|&c| doc.component_name(c) == Some(name))
        .unwrap_or_else(|| panic!("a component named {name}"))
}

/// The component definitions of a file that always face the camera.
fn facing(bytes: &[u8]) -> Vec<String> {
    Model::parse(bytes)
        .unwrap()
        .definitions
        .into_iter()
        .filter(|d| d.kind == DefinitionKind::Component && d.behavior.always_faces_camera)
        .map(|d| d.name)
        .collect()
}

#[test]
fn the_flag_round_trips_through_every_release() {
    for target in TARGETS {
        let mut doc = two_components();
        assert!(facing(&export(&doc, target, env()).unwrap().bytes).is_empty());
        let figure = def(&doc, "Figure");
        doc.set_component_faces_camera(figure, true).unwrap();
        let out = export(&doc, target, env()).unwrap();
        assert_eq!(facing(&out.bytes), ["Figure"], "{target:?}");
        let (back, _) = open(&out.bytes);
        assert!(back.component_faces_camera(def(&back, "Figure")));
        assert!(!back.component_faces_camera(def(&back, "Post")));
    }
}

#[test]
fn switching_it_reaches_the_file_a_document_was_opened_from() {
    for target in TARGETS {
        let mut doc = two_components();
        let figure = def(&doc, "Figure");
        doc.set_component_faces_camera(figure, true).unwrap();
        let bytes = export(&doc, target, env()).unwrap().bytes;
        let (mut doc, src) = open(&bytes);
        let same = save(&doc, target, env(), Some(&src)).unwrap();
        assert_eq!(facing(&same.export.bytes), ["Figure"], "{target:?}");
        let (figure, post) = (def(&doc, "Figure"), def(&doc, "Post"));
        doc.set_component_faces_camera(figure, false).unwrap();
        doc.set_component_faces_camera(post, true).unwrap();
        let saved = save(&doc, target, env(), Some(&src)).unwrap();
        assert_eq!(facing(&saved.export.bytes), ["Post"], "{target:?}");
    }
}

/// SketchUp turns a component about its origin. One drawn away from its
/// origin would swing around it there, so it stands still in SketchUp, and
/// still faces the camera when Hefty reads the file again.
#[test]
fn a_component_away_from_its_origin_stands_still_in_sketchup_only() {
    for target in TARGETS {
        let mut doc = two_components();
        let i = doc
            .instance_ids()
            .into_iter()
            .find(|&i| doc.instance_def(i) == Some(def(&doc, "Post")))
            .unwrap();
        let (outer, ..) = doc.make_component(&[NodeId::Instance(i)]).unwrap();
        doc.set_component_name(outer, Some("Far".to_string()))
            .unwrap();
        doc.set_component_faces_camera(outer, true).unwrap();
        let bytes = export(&doc, target, env()).unwrap().bytes;
        assert!(facing(&bytes).is_empty(), "{target:?}");
        let (mut back, src) = open(&bytes);
        let post = def(&back, "Far");
        assert!(back.component_faces_camera(post), "{target:?}");
        // Saved back over its file unchanged, and then switched off.
        let same = save(&back, target, env(), Some(&src)).unwrap().export.bytes;
        assert!(
            open(&same)
                .0
                .component_faces_camera(def(&open(&same).0, "Far"))
        );
        back.set_component_faces_camera(post, false).unwrap();
        let off = save(&back, target, env(), Some(&src)).unwrap().export.bytes;
        let (off, _) = open(&off);
        assert!(!off.component_faces_camera(def(&off, "Far")), "{target:?}");
    }
}
