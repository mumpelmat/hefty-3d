//! Executable specs for `hefty-scene-view` (HEW_FILE_FORMAT.md, Defined
//! features and §4.14): a Scene that captures the display also keeps the
//! render mode and the tangent edges, on two keys of its entry; and for
//! `hefty-clay-view`, the clay view on a third, and `hefty-scene-toggles`,
//! three more switches of the view.

use crate::common;

use common::format_scan::{self as raw, scan};
use kernel::{ClayView, DisplayState, Document, RenderMode, SceneProps};
use serde_json::{Value, json};

const FEATURE: &str = "hefty-scene-view";

fn view(render_mode: Option<RenderMode>, tangent_edges: Option<bool>) -> DisplayState {
    DisplayState {
        render_mode,
        tangent_edges,
        ..DisplayState::toggles(true, false, true)
    }
}

/// A document with one Scene that captured `display`.
fn doc_with(display: Option<DisplayState>) -> (Document, u64) {
    let mut doc = Document::new();
    let sid = doc
        .add_scene(Some("View".into()), SceneProps::ALL, None, display, None)
        .expect("add");
    (doc, sid)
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

#[test]
fn a_scene_keeps_its_render_mode_and_tangent_edges_through_a_save() {
    let captured = view(Some(RenderMode::Xray), Some(false));
    let (doc, sid) = doc_with(Some(captured));
    let bytes = doc.save();

    let loaded = Document::load(&bytes).expect("load");
    assert_eq!(loaded.scene(sid).unwrap().display, Some(captured));
    assert!(loaded.carry().is_empty(), "the Scene owns the data");
    assert_eq!(loaded.save(), bytes, "round trip is byte-identical");

    let m = manifest(&bytes);
    assert_eq!(m["scenes"][0]["render_mode"], json!("xray"));
    assert_eq!(m["scenes"][0]["tangent_edges"], json!(false));
    assert_eq!(
        m["scenes"][0]["display"],
        json!({ "grid": true, "axes": false, "guides": true }),
        "the baseline object keeps its three toggles"
    );
}

#[test]
fn a_file_with_scene_view_declares_the_feature_in_container_34() {
    let (doc, _) = doc_with(Some(view(Some(RenderMode::Wireframe), None)));
    let s = scan(&doc.save()).unwrap();
    assert_eq!(s.container, 34, "container");
    assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
    assert_eq!(s.feature_names(), [FEATURE]);
    let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
    assert_eq!(decl["since"], "1.6.0", "{decl}");
    assert_eq!(decl["rule"], "keep", "{decl}");
    assert_eq!(
        decl["claims"],
        json!(["scenes.render_mode", "scenes.tangent_edges"]),
        "{decl}"
    );
    assert!(
        s.entries
            .iter()
            .any(|e| e.array == "scenes" && e.post_keys == ["render_mode"]),
        "{:?}",
        s.entries
    );
}

#[test]
fn a_scene_without_view_settings_saves_the_bytes_it_always_did() {
    for display in [None, Some(DisplayState::toggles(true, true, false))] {
        let (doc, _) = doc_with(display);
        let s = scan(&doc.save()).unwrap();
        assert_eq!(s.container, 33, "{display:?}");
        assert!(s.features.is_empty(), "{display:?}");
    }
}

#[test]
fn recapturing_without_view_settings_drops_the_keys() {
    let (mut doc, sid) = doc_with(Some(view(Some(RenderMode::Shaded), Some(true))));
    doc.update_scene(
        sid,
        SceneProps::ALL,
        None,
        Some(DisplayState::toggles(false, false, false)),
    )
    .unwrap();
    let bytes = doc.save();
    assert_eq!(scan(&bytes).unwrap().container, 33);
    let m = manifest(&bytes);
    assert!(m["scenes"][0].get("render_mode").is_none());
    assert!(m["scenes"][0].get("tangent_edges").is_none());
}

#[test]
fn a_build_that_does_not_know_the_feature_keeps_the_keys() {
    let (doc, sid) = doc_with(Some(view(Some(RenderMode::Xray), Some(true))));
    let bytes = doc.save();
    let masked = Document::load_masked(&bytes, &[FEATURE]).expect("loads masked");
    assert_eq!(
        masked.scene(sid).unwrap().display,
        Some(DisplayState::toggles(true, false, true)),
        "a build without the feature sees only the toggles"
    );
    let reported = masked.newer_data();
    assert!(
        reported
            .features
            .iter()
            .any(|f| f.name.as_deref() == Some(FEATURE)),
        "{reported:?}"
    );
    assert_eq!(masked.save(), bytes, "and writes the same bytes back");
}

#[test]
fn a_value_this_build_cannot_read_stays_a_leftover() {
    let (doc, sid) = doc_with(Some(view(Some(RenderMode::Xray), Some(true))));
    let bytes = with_manifest(&doc.save(), |m| {
        m["scenes"][0]["render_mode"] = json!("sepia");
    });
    let (loaded, report) = Document::load_with_report(&bytes).expect("load");
    assert_eq!(
        loaded.scene(sid).unwrap().display,
        Some(view(None, Some(true))),
        "the readable key is adopted, the other is not"
    );
    assert_eq!(report.leftovers.len(), 1, "{report:?}");
    let m = manifest(&loaded.save());
    assert_eq!(
        m["scenes"][0]["render_mode"],
        json!("sepia"),
        "kept as it was"
    );
    assert_eq!(m["scenes"][0]["tangent_edges"], json!(true));
}

#[test]
fn the_keys_on_a_scene_without_display_stay_leftovers() {
    let (doc, sid) = doc_with(Some(view(Some(RenderMode::Wireframe), None)));
    let bytes = with_manifest(&doc.save(), |m| {
        m["scenes"][0].as_object_mut().unwrap().remove("display");
    });
    let (loaded, report) = Document::load_with_report(&bytes).expect("load");
    assert_eq!(loaded.scene(sid).unwrap().display, None);
    assert_eq!(report.leftovers.len(), 1, "{report:?}");
}

#[test]
fn a_part_the_scene_did_not_capture_never_counts_as_drift() {
    let (doc, sid) = doc_with(Some(view(Some(RenderMode::Xray), None)));
    let live = |mode, tangent| view(Some(mode), Some(tangent));
    let drift = |d: DisplayState| doc.scene_drift(sid, None, Some(&d)).unwrap().props.display;
    assert!(!drift(live(RenderMode::Xray, true)));
    assert!(
        !drift(live(RenderMode::Xray, false)),
        "tangent edges were not captured"
    );
    assert!(drift(live(RenderMode::Shaded, true)), "the render mode was");
    let mut toggled = live(RenderMode::Xray, true);
    toggled.grid = false;
    assert!(drift(toggled));
}

const CLAY: &str = "hefty-clay-view";

#[test]
fn a_scene_keeps_its_clay_view_under_a_feature_of_its_own() {
    for (clay, token) in [
        (ClayView::All, "all"),
        (ClayView::OpaqueOnly, "opaque_only"),
    ] {
        let captured = DisplayState {
            clay: Some(clay),
            ..view(Some(RenderMode::Shaded), Some(false))
        };
        let (doc, sid) = doc_with(Some(captured));
        let bytes = doc.save();
        assert_eq!(manifest(&bytes)["scenes"][0]["clay"], json!(token));

        let s = scan(&bytes).unwrap();
        assert_eq!(s.container, 34);
        assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
        assert_eq!(s.feature_names(), [CLAY, FEATURE]);
        let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
        assert_eq!(decl["since"], "1.6.1", "{decl}");
        assert_eq!(decl["rule"], "keep", "{decl}");
        assert_eq!(decl["claims"], json!(["scenes.clay"]), "{decl}");

        let loaded = Document::load(&bytes).expect("load");
        assert_eq!(loaded.scene(sid).unwrap().display, Some(captured));
        assert!(loaded.carry().is_empty(), "the Scene owns the data");
        assert_eq!(loaded.save(), bytes, "round trip is byte-identical");
    }
}

#[test]
fn a_scene_captured_without_the_clay_view_writes_nothing_of_it() {
    let (doc, _) = doc_with(Some(view(Some(RenderMode::Shaded), Some(false))));
    let bytes = doc.save();
    assert_eq!(scan(&bytes).unwrap().feature_names(), [FEATURE]);
    assert!(manifest(&bytes)["scenes"][0].get("clay").is_none());
}

#[test]
fn a_build_without_the_clay_view_shows_the_rest_of_the_scene_and_keeps_the_key() {
    let shaded = view(Some(RenderMode::Shaded), Some(true));
    let (doc, sid) = doc_with(Some(DisplayState {
        clay: Some(ClayView::All),
        ..shaded
    }));
    let bytes = doc.save();
    let masked = Document::load_masked(&bytes, &[CLAY]).expect("loads masked");
    assert_eq!(masked.scene(sid).unwrap().display, Some(shaded));
    assert_eq!(masked.save(), bytes, "and writes the same bytes back");
}

#[test]
fn a_clay_value_this_build_cannot_read_stays_a_leftover() {
    let (doc, sid) = doc_with(Some(DisplayState {
        clay: Some(ClayView::All),
        ..view(Some(RenderMode::Shaded), None)
    }));
    let bytes = with_manifest(&doc.save(), |m| m["scenes"][0]["clay"] = json!("mud"));
    let (loaded, report) = Document::load_with_report(&bytes).expect("load");
    assert_eq!(loaded.scene(sid).unwrap().display.unwrap().clay, None);
    assert_eq!(report.leftovers.len(), 1, "{report:?}");
    assert_eq!(
        manifest(&loaded.save())["scenes"][0]["clay"],
        json!("mud"),
        "kept as it was"
    );
}

#[test]
fn the_clay_view_counts_as_drift_once_a_scene_captures_the_view() {
    let drift = |captured: DisplayState, live: DisplayState| {
        let (doc, sid) = doc_with(Some(captured));
        doc.scene_drift(sid, None, Some(&live))
            .unwrap()
            .props
            .display
    };
    let off = view(Some(RenderMode::Shaded), Some(true));
    let on = |clay| DisplayState {
        clay: Some(clay),
        ..off
    };
    assert!(!drift(on(ClayView::All), on(ClayView::All)));
    assert!(drift(on(ClayView::All), on(ClayView::OpaqueOnly)));
    assert!(drift(on(ClayView::All), off));
    assert!(
        drift(off, on(ClayView::All)),
        "a Scene that kept its render mode was captured without clay"
    );
    assert!(
        !drift(view(None, None), on(ClayView::All)),
        "a Scene from before the feature says nothing about it"
    );
}

const TOGGLES: &str = "hefty-scene-toggles";

/// Ambient occlusion on, part axes off, the section planes' frames on.
fn with_toggles(base: DisplayState) -> DisplayState {
    DisplayState {
        ambient_occlusion: Some(true),
        part_axes: Some(false),
        section_frames: Some(true),
        ..base
    }
}

#[test]
fn a_scene_keeps_the_other_switches_of_the_view() {
    let captured = with_toggles(view(Some(RenderMode::Shaded), Some(false)));
    let (doc, sid) = doc_with(Some(captured));
    let bytes = doc.save();
    let scene = &manifest(&bytes)["scenes"][0];
    assert_eq!(scene["ambient_occlusion"], json!(true));
    assert_eq!(scene["part_axes"], json!(false));
    assert_eq!(scene["section_frames"], json!(true));

    let s = scan(&bytes).unwrap();
    assert_eq!(s.container, 34);
    assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
    assert_eq!(s.feature_names(), [TOGGLES, FEATURE]);
    let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
    assert_eq!(decl["since"], "1.7.2", "{decl}");
    assert_eq!(decl["rule"], "keep", "{decl}");
    assert_eq!(
        decl["claims"],
        json!([
            "scenes.ambient_occlusion",
            "scenes.part_axes",
            "scenes.section_frames"
        ]),
        "{decl}"
    );

    let loaded = Document::load(&bytes).expect("load");
    assert_eq!(loaded.scene(sid).unwrap().display, Some(captured));
    assert!(loaded.carry().is_empty(), "the Scene owns the data");
    assert_eq!(loaded.save(), bytes, "round trip is byte-identical");
}

#[test]
fn a_build_without_the_other_switches_shows_the_rest_and_keeps_them() {
    let shaded = view(Some(RenderMode::Shaded), Some(true));
    let (doc, sid) = doc_with(Some(with_toggles(shaded)));
    let bytes = doc.save();
    let masked = Document::load_masked(&bytes, &[TOGGLES]).expect("loads masked");
    assert_eq!(masked.scene(sid).unwrap().display, Some(shaded));
    assert_eq!(masked.save(), bytes, "and writes the same bytes back");
}

#[test]
fn a_switch_this_build_cannot_read_stays_a_leftover_beside_the_others() {
    let (doc, sid) = doc_with(Some(with_toggles(view(None, None))));
    let bytes = with_manifest(&doc.save(), |m| m["scenes"][0]["part_axes"] = json!("some"));
    let (loaded, report) = Document::load_with_report(&bytes).expect("load");
    let display = loaded.scene(sid).unwrap().display.unwrap();
    assert_eq!(display.part_axes, None);
    assert_eq!(display.ambient_occlusion, Some(true));
    assert_eq!(report.leftovers.len(), 1, "{report:?}");
    assert_eq!(
        manifest(&loaded.save())["scenes"][0]["part_axes"],
        json!("some"),
        "kept as it was"
    );
}

#[test]
fn each_switch_counts_as_drift_only_when_the_scene_captured_it() {
    let drift = |captured: DisplayState, live: DisplayState| {
        let (doc, sid) = doc_with(Some(captured));
        doc.scene_drift(sid, None, Some(&live))
            .unwrap()
            .props
            .display
    };
    let base = view(Some(RenderMode::Shaded), Some(true));
    let captured = with_toggles(base);
    assert!(!drift(captured, captured));
    for live in [
        DisplayState {
            ambient_occlusion: Some(false),
            ..captured
        },
        DisplayState {
            part_axes: Some(true),
            ..captured
        },
        DisplayState {
            section_frames: Some(false),
            ..captured
        },
    ] {
        assert!(drift(captured, live), "{live:?}");
        assert!(!drift(base, live), "an older Scene says nothing about it");
    }
}
