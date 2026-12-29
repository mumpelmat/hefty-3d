// Test-only: suppress the workspace clippy.toml ban for this integration-test
// crate (no document a user keeps is built here).
#![allow(clippy::disallowed_methods)]

//! The sun shadows in a `.skp`: written as SketchUp's own settings, for the
//! model and for each scene, read back from them, and kept right when a file
//! is saved back over its source.

use kernel::{DisplayState, Document, SceneProps, ShadowSettings};
use skp_export::{SkpSource, Target, WriteEnv, export, save};
use skpwright::{Model, Release};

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

fn afternoon() -> ShadowSettings {
    ShadowSettings {
        on: true,
        year: 2026,
        month: 7,
        day: 14,
        minute: 16 * 60 + 45,
        place: "Wellington".into(),
        country: "New Zealand".into(),
        latitude: -41.2866,
        longitude: 174.7756,
        utc_offset: 12 * 60,
        daylight_saving: false,
        north: 30.0,
        on_faces: true,
        on_ground: false,
        soft: true,
        light: 70,
        dark: 30,
    }
}

fn close(a: &ShadowSettings, b: &ShadowSettings) {
    assert!((a.north - b.north).abs() < 1e-9, "{} {}", a.north, b.north);
    let a = ShadowSettings {
        north: b.north,
        ..a.clone()
    };
    assert_eq!(a, *b);
}

fn scene(doc: &mut Document, name: &str) {
    let display = DisplayState::toggles(true, true, true);
    doc.add_scene(
        Some(name.into()),
        SceneProps::ALL,
        None,
        Some(display),
        None,
    )
    .unwrap();
}

#[test]
fn a_document_without_shadows_says_nothing_of_them() {
    for target in TARGETS {
        let mut doc = Document::new();
        scene(&mut doc, "Plain");
        let bytes = export(&doc, target, env()).unwrap().bytes;
        let (back, _) = open(&bytes);
        assert_eq!(back.shadows(), None, "{target:?}");
        assert_eq!(back.scenes()[0].shadows, Some(None), "{target:?}");
    }
}

#[test]
fn shadows_go_out_and_come_back_for_the_model_and_its_scenes() {
    let evening = ShadowSettings {
        minute: 19 * 60,
        on: false,
        ..afternoon()
    };
    for target in TARGETS {
        let mut doc = Document::new();
        scene(&mut doc, "Before");
        doc.set_shadows(Some(afternoon()));
        scene(&mut doc, "Afternoon");
        doc.set_shadows(Some(evening.clone()));

        let bytes = export(&doc, target, env()).unwrap().bytes;
        let model = Model::parse(&bytes).unwrap();
        let info = model.shadows.as_ref().unwrap();
        assert_eq!(
            (info.city.as_str(), info.tz_offset_h, info.displayed),
            ("Wellington", 12.0, false)
        );
        // North turned a third of the way toward red (+X).
        assert!((info.north[0] - 0.5).abs() < 1e-9 && info.north[1] > 0.8);

        let (back, _) = open(&bytes);
        close(back.shadows().unwrap(), &evening);
        let shown = |i: usize| back.scenes()[i].shadows.clone().flatten().unwrap();
        assert!(!shown(0).on, "a scene from before shows none");
        close(&shown(1), &afternoon());
    }
}

#[test]
fn a_save_back_follows_a_change_and_keeps_what_hew_does_not_hold() {
    let mut doc = Document::new();
    doc.set_shadows(Some(afternoon()));
    scene(&mut doc, "Afternoon");
    let bytes = export(&doc, Target::ByContent, env()).unwrap().bytes;
    let mut model = Model::parse(&bytes).unwrap();
    model.shadows.as_mut().unwrap().from_edges = true;
    model.scenes[0]
        .shadows
        .as_mut()
        .unwrap()
        .use_sun_for_shading = true;
    let theirs = skpwright::Document::from_model(&model)
        .unwrap()
        .write()
        .unwrap();

    let (mut doc, src) = open(&theirs);
    let morning = ShadowSettings {
        minute: 8 * 60,
        ..doc.shadows().unwrap().clone()
    };
    doc.set_shadows(Some(morning));
    let saved = save(&doc, Target::ByContent, env(), Some(&src))
        .unwrap()
        .export
        .bytes;
    let back = Model::parse(&saved).unwrap();
    let info = back.shadows.as_ref().unwrap();
    assert_eq!(info.time % 86_400, 8 * 3600);
    assert!(info.from_edges, "kept");
    let page = back.scenes[0].shadows.as_ref().unwrap();
    assert_eq!(page.time % 86_400, (16 * 60 + 45) * 60);
    assert!(page.use_sun_for_shading, "kept");
}
