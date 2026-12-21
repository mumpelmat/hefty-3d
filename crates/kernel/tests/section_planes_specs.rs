//! Executable specs for section planes as model data
//! (docs/dev/design/section-planes.md) and the `hefty-section-planes`
//! feature (HEW_FILE_FORMAT.md, Defined features, §4.13, §4.14).

use crate::common;

use common::format_scan::{self as raw, scan};
use kernel::{
    Document, DocumentError, SceneProps, SectionPlanePatch, SectionPlaneState, Transform,
    math::{Point3, Vec3},
};
use serde_json::{Value, json};

const FEATURE: &str = "hefty-section-planes";

fn z() -> Vec3 {
    Vec3::new(0.0, 0.0, 1.0)
}

fn at(h: f64) -> Point3 {
    Point3::new(0.0, 0.0, h)
}

fn state(h: f64, active: bool) -> SectionPlaneState {
    SectionPlaneState {
        origin: at(h),
        normal: z(),
        active,
    }
}

fn manifest(bytes: &[u8]) -> Value {
    let zip = raw::read_zip(bytes).unwrap();
    let (_, text) = zip.iter().find(|(n, _)| n == "manifest.json").unwrap();
    serde_json::from_slice(text).unwrap()
}

fn with_manifest(bytes: &[u8], patch: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut zip = raw::read_zip(bytes).unwrap();
    let entry = zip.iter_mut().find(|(n, _)| n == "manifest.json").unwrap();
    let mut m: Value = serde_json::from_slice(&entry.1).unwrap();
    patch(&mut m);
    entry.1 = serde_json::to_vec_pretty(&m).unwrap();
    raw::write_zip(&zip)
}

fn section_only() -> SceneProps {
    let mut p = SceneProps::NONE;
    p.section = true;
    p
}

// ------------------------------------------------------------- the model

#[test]
fn planes_get_their_own_ids_and_names() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let b = doc
        .add_section_plane(Some("  ".into()), at(2.0), z(), false)
        .unwrap();
    let c = doc
        .add_section_plane(Some("Cut A".into()), at(3.0), z(), false)
        .unwrap();
    assert_eq!((a, b, c), (1, 2, 3));
    let names: Vec<&str> = doc
        .section_planes()
        .iter()
        .map(|p| p.name.as_str())
        .collect();
    assert_eq!(names, ["Section Plane 1", "Section Plane 2", "Cut A"]);
    assert!(doc.sids().next().is_none(), "planes take no entity sid");
}

#[test]
fn several_planes_cut_at_once() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let b = doc.add_section_plane(None, at(2.0), z(), true).unwrap();
    let active = |d: &Document| -> Vec<u64> {
        d.section_planes()
            .iter()
            .filter(|p| p.active)
            .map(|p| p.id)
            .collect()
    };
    assert_eq!(
        active(&doc),
        [a, b],
        "a new active plane leaves the other on"
    );
    assert_eq!(
        doc.section_plane(),
        Some(state(1.0, true)),
        "the baseline view is the first active plane"
    );
    doc.set_section_plane_active(a, false).unwrap();
    assert_eq!(active(&doc), [b]);
    doc.set_section_plane_active(b, false).unwrap();
    assert!(active(&doc).is_empty());
    assert_eq!(
        doc.section_plane(),
        Some(state(1.0, false)),
        "the baseline view is the first plane, turned off"
    );
}

#[test]
fn every_edit_is_one_undo_step() {
    let mut doc = Document::new();
    let start = doc.undo_depth();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    doc.update_section_plane(
        a,
        SectionPlanePatch {
            origin: Some(at(4.0)),
            ..Default::default()
        },
    )
    .unwrap();
    doc.update_section_plane(
        a,
        SectionPlanePatch {
            name: Some("Front".into()),
            ..Default::default()
        },
    )
    .unwrap();
    doc.set_section_plane_active(a, false).unwrap();
    doc.remove_section_plane(a).unwrap();
    assert_eq!(doc.undo_depth(), start + 5);
    assert!(doc.section_planes().is_empty());

    doc.undo().unwrap();
    assert_eq!(doc.section_planes()[0].name, "Front");
    assert!(!doc.section_planes()[0].active);
    doc.undo().unwrap();
    assert!(doc.section_planes()[0].active);
    doc.undo().unwrap();
    assert_eq!(doc.section_planes()[0].name, "Section Plane 1");
    doc.undo().unwrap();
    assert_eq!(doc.section_planes()[0].origin, at(1.0));
    doc.undo().unwrap();
    assert!(doc.section_planes().is_empty());
    for _ in 0..5 {
        doc.redo().unwrap();
    }
    assert!(doc.section_planes().is_empty());
}

#[test]
fn an_edit_that_changes_nothing_records_nothing() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let depth = doc.undo_depth();
    doc.set_section_plane_active(a, true).unwrap();
    doc.update_section_plane(a, SectionPlanePatch::default())
        .unwrap();
    assert_eq!(doc.undo_depth(), depth);
}

#[test]
fn a_stale_id_and_a_bad_normal_are_refused_and_change_nothing() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let depth = doc.undo_depth();
    assert_eq!(
        doc.remove_section_plane(99),
        Err(DocumentError::UnknownSectionPlane)
    );
    assert_eq!(
        doc.update_section_plane(
            a,
            SectionPlanePatch {
                normal: Some(Vec3::new(0.0, 0.0, 2.0)),
                ..Default::default()
            }
        ),
        Err(DocumentError::InvalidSectionPlane)
    );
    assert_eq!(
        doc.add_section_plane(None, at(f64::NAN), z(), false),
        Err(DocumentError::InvalidSectionPlane)
    );
    assert_eq!(doc.undo_depth(), depth);
    assert_eq!(doc.section_planes().len(), 1);
}

#[test]
fn a_pose_moves_and_turns_a_plane() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let turn = Transform::rotation(Vec3::new(1.0, 0.0, 0.0), std::f64::consts::FRAC_PI_2).unwrap();
    doc.transform_section_plane(a, &turn).unwrap();
    let p = &doc.section_planes()[0];
    assert!(
        p.origin.approx_eq(Point3::new(0.0, -1.0, 0.0), 1e-9),
        "{p:?}"
    );
    assert!(p.normal.approx_eq(Vec3::new(0.0, -1.0, 0.0), 1e-9), "{p:?}");
    // A mirror keeps the removed side on the mirrored side.
    let mirror = Transform::scale(Vec3::new(1.0, 1.0, -1.0));
    let b = doc.add_section_plane(None, at(2.0), z(), false).unwrap();
    doc.transform_section_plane(b, &mirror).unwrap();
    let q = doc.section_plane_by_id(b).unwrap();
    assert!(q.origin.approx_eq(at(-2.0), 1e-9));
    assert!(q.normal.approx_eq(Vec3::new(0.0, 0.0, -1.0), 1e-9));
}

// --------------------------------------------------------------- scenes

#[test]
fn a_scene_turns_on_the_plane_it_remembers() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let front = doc
        .add_scene(Some("Front".into()), section_only(), None, None, None)
        .unwrap();
    doc.set_section_plane_active(a, false).unwrap();
    let b = doc.add_section_plane(None, at(2.0), z(), true).unwrap();
    let side = doc
        .add_scene(Some("Side".into()), section_only(), None, None, None)
        .unwrap();
    assert!(doc.scene_drift(front, None, None).unwrap().props.section);

    // The plane moved after the capture: the scene shows it where it is.
    doc.update_section_plane(
        a,
        SectionPlanePatch {
            origin: Some(at(1.5)),
            ..Default::default()
        },
    )
    .unwrap();
    let resolved = doc.apply_scene(front).unwrap();
    assert_eq!(resolved.section, Some(Some(state(1.5, true))));
    assert!(doc.section_plane_by_id(a).unwrap().active);
    assert!(!doc.section_plane_by_id(b).unwrap().active);
    assert!(!doc.scene_drift(front, None, None).unwrap().any());

    doc.apply_scene(side).unwrap();
    assert!(doc.section_plane_by_id(b).unwrap().active);
    assert!(!doc.section_plane_by_id(a).unwrap().active);
}

#[test]
fn a_deleted_plane_is_a_stale_reference_until_undone() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let sid = doc
        .add_scene(None, section_only(), None, None, None)
        .unwrap();
    doc.remove_section_plane(a).unwrap();
    let drift = doc.scene_drift(sid, None, None).unwrap();
    assert_eq!(drift.stale_refs, 1);
    assert_eq!(doc.scene(sid).unwrap().section, Some(None));
    doc.undo().unwrap();
    let drift = doc.scene_drift(sid, None, None).unwrap();
    assert_eq!(drift.stale_refs, 0);
    assert!(!drift.any());
    assert_eq!(
        doc.scene(sid).unwrap().section,
        Some(Some(state(1.0, true)))
    );
}

// ---------------------------------------------------------- file format

#[test]
fn one_plane_writes_only_the_baseline_keys() {
    let mut doc = Document::new();
    doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    doc.add_scene(None, section_only(), None, None, None)
        .unwrap();
    let bytes = doc.save();
    let m = manifest(&bytes);
    assert!(m.get("section_planes").is_none());
    assert_eq!(m["format_version"], 33);
    assert_eq!(m["section_plane"]["active"], json!(true));
    let loaded = Document::load(&bytes).unwrap();
    assert_eq!(loaded.section_planes(), doc.section_planes());
    assert_eq!(loaded.save(), bytes, "byte-identical");
}

/// Two planes, the second active, and a Scene for each.
fn two_planes() -> (Document, u64, u64, u64, u64) {
    let mut doc = Document::new();
    let a = doc
        .add_section_plane(Some("Front".into()), at(1.0), z(), true)
        .unwrap();
    let front = doc
        .add_scene(Some("Front".into()), section_only(), None, None, None)
        .unwrap();
    doc.set_section_plane_active(a, false).unwrap();
    let b = doc
        .add_section_plane(Some("Top".into()), at(2.0), z(), true)
        .unwrap();
    let top = doc
        .add_scene(Some("Top".into()), section_only(), None, None, None)
        .unwrap();
    (doc, a, b, front, top)
}

#[test]
fn several_planes_round_trip_through_the_feature() {
    let (doc, a, b, front, top) = two_planes();
    let bytes = doc.save();
    let s = scan(&bytes).unwrap();
    assert_eq!(s.container, 34);
    assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
    assert_eq!(s.feature_names(), [FEATURE]);
    let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
    assert_eq!(decl["rule"], "keep", "{decl}");
    assert_eq!(decl["claims"], json!(["manifest.section_planes"]), "{decl}");

    let m = manifest(&bytes);
    assert_eq!(m["section_plane"]["origin"], json!([0.0, 0.0, 2.0]));
    assert_eq!(m["scenes"][0]["section"]["origin"], json!([0.0, 0.0, 1.0]));
    assert_eq!(m["section_planes"]["planes"][0]["name"], json!("Front"));
    assert_eq!(
        m["section_planes"]["scenes"],
        json!([{ "sid": front, "on": [a] }, { "sid": top, "on": [b] }])
    );

    let loaded = Document::load(&bytes).unwrap();
    assert_eq!(loaded.section_planes(), doc.section_planes());
    assert_eq!(loaded.scenes(), doc.scenes());
    assert!(loaded.carry().is_empty(), "the planes own the data");
    assert_eq!(loaded.save(), bytes, "byte-identical");
}

#[test]
fn a_build_without_the_feature_keeps_it_and_its_edit_wins() {
    let (doc, _a, b, _front, _top) = two_planes();
    let bytes = doc.save();
    let mut older = Document::load_masked(&bytes, &[FEATURE]).expect("masked");
    assert_eq!(older.section_plane(), Some(state(2.0, true)));
    assert_eq!(older.save(), bytes, "unchanged, it writes the same bytes");

    // The older build moves its one plane.
    older.set_section_plane(state(5.0, true)).unwrap();
    let edited = older.save();
    let back = Document::load(&edited).unwrap();
    assert_eq!(back.section_planes().len(), 2, "the other plane is kept");
    assert_eq!(back.section_plane_by_id(b).unwrap().origin, at(5.0));
    assert_eq!(back.section_planes()[0].name, "Front");
}

#[test]
fn a_file_without_the_feature_reads_its_scenes_as_planes() {
    // As Hew 1.5.1 writes it: one plane, Scenes holding other cuts.
    let mut doc = Document::new();
    doc.set_section_plane(state(1.0, true)).unwrap();
    let one = doc
        .add_scene(Some("One".into()), section_only(), None, None, None)
        .unwrap();
    let two = doc
        .add_scene(Some("Two".into()), section_only(), None, None, None)
        .unwrap();
    let bytes = with_manifest(&doc.save(), |m| {
        m["scenes"][1]["section"] = json!({
            "origin": [0.0, 0.0, 3.0], "normal": [0.0, 0.0, 1.0], "active": true
        });
    });
    let loaded = Document::load(&bytes).unwrap();
    let names: Vec<&str> = loaded
        .section_planes()
        .iter()
        .map(|p| p.name.as_str())
        .collect();
    assert_eq!(names, ["Section Plane 1", "Section Plane 2"]);
    assert!(!loaded.section_planes()[1].active);
    let on = |sid| loaded.scene(sid).unwrap().section_planes.clone().unwrap();
    assert_eq!(on(one), [1].into());
    assert_eq!(on(two), [2].into());
    assert!(
        manifest(&loaded.save()).get("section_planes").is_none(),
        "what the baseline keys said needs no feature"
    );
    assert_eq!(
        manifest(&loaded.save()),
        manifest(&bytes),
        "the same manifest (the patch reordered the keys)"
    );
}

#[test]
fn a_value_this_build_cannot_read_stays_a_leftover() {
    let (doc, ..) = two_planes();
    let bytes = with_manifest(&doc.save(), |m| {
        m["section_planes"]["planes"][0]["normal"] = json!([0.0, 0.0, 3.0]);
    });
    let (loaded, report) = Document::load_with_report(&bytes).expect("load");
    assert_eq!(report.leftovers.len(), 1, "{report:?}");
    assert_eq!(
        loaded.section_planes().len(),
        2,
        "read from the baseline keys instead"
    );
}

#[test]
fn a_scene_turns_on_every_plane_it_remembers() {
    let mut doc = Document::new();
    let a = doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    let b = doc
        .add_section_plane(None, at(2.0), Vec3::new(1.0, 0.0, 0.0), true)
        .unwrap();
    let both = doc
        .add_scene(Some("Both".into()), section_only(), None, None, None)
        .unwrap();
    doc.set_section_plane_active(a, false).unwrap();
    doc.set_section_plane_active(b, false).unwrap();
    assert!(doc.scene_drift(both, None, None).unwrap().props.section);
    doc.apply_scene(both).unwrap();
    assert!(doc.section_planes().iter().all(|p| p.active));
    assert!(!doc.scene_drift(both, None, None).unwrap().any());

    let bytes = doc.save();
    let m = manifest(&bytes);
    assert_eq!(m["section_plane"]["origin"], json!([0.0, 0.0, 1.0]));
    assert_eq!(
        m["section_planes"]["scenes"],
        json!([{ "sid": both, "on": [a, b] }]),
        "two active planes say more than the baseline keys"
    );
    let loaded = Document::load(&bytes).unwrap();
    assert_eq!(loaded.section_planes(), doc.section_planes());
    assert_eq!(loaded.scenes(), doc.scenes());
    assert_eq!(loaded.save(), bytes, "byte-identical");
}

#[test]
fn a_document_rescale_carries_the_planes_and_undoes_with_them() {
    let mut doc = Document::new();
    doc.add_section_plane(None, at(1.0), z(), true).unwrap();
    doc.rescale_document(2.0).unwrap();
    assert_eq!(doc.section_planes()[0].origin, at(2.0));
    assert_eq!(doc.section_planes()[0].normal, z());
    doc.undo().unwrap();
    assert_eq!(doc.section_planes()[0].origin, at(1.0));
    doc.redo().unwrap();
    assert_eq!(doc.section_planes()[0].origin, at(2.0));
}
