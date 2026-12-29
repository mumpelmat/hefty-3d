//! Executable specs for the sun shadows (`kernel::ShadowSettings`) and the
//! `hefty-shadows` feature (HEW_FILE_FORMAT.md, Defined features and §4.18).

use crate::common;

use common::format_scan::{self as raw, scan};
use kernel::{DisplayState, Document, SceneProps, ShadowSettings};
use proptest::prelude::*;
use serde_json::{Value, json};

const FEATURE: &str = "hefty-shadows";

fn noon() -> ShadowSettings {
    ShadowSettings {
        on: true,
        year: 2026,
        month: 6,
        day: 21,
        minute: 14 * 60 + 30,
        place: "Reykjavík".into(),
        country: "Iceland".into(),
        latitude: 64.1466,
        longitude: -21.9426,
        utc_offset: 0,
        daylight_saving: false,
        north: 12.5,
        on_faces: true,
        on_ground: true,
        soft: true,
        light: 80,
        dark: 45,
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

fn scene(doc: &mut Document, name: &str) -> u64 {
    let display = DisplayState::toggles(true, true, true);
    doc.add_scene(
        Some(name.into()),
        SceneProps::ALL,
        None,
        Some(display),
        None,
    )
    .unwrap()
}

#[test]
fn a_document_that_never_used_shadows_writes_nothing_of_them() {
    let mut doc = Document::new();
    assert_eq!(doc.shadows(), None);
    scene(&mut doc, "Plain");
    let bytes = doc.save();
    assert_eq!(scan(&bytes).unwrap().container, 33);
    doc.set_shadows(Some(noon()));
    assert_ne!(doc.save(), bytes);
    doc.set_shadows(None);
    assert_eq!(doc.save(), bytes);
}

#[test]
fn shadows_are_view_state() {
    let mut doc = Document::new();
    let hash = doc.state_hash();
    doc.set_shadows(Some(noon()));
    assert_eq!(doc.state_hash(), hash);
    assert!(!doc.can_undo());
}

#[test]
fn a_value_out_of_range_is_brought_into_it() {
    let mut doc = Document::new();
    doc.set_shadows(Some(ShadowSettings {
        year: 2027,
        month: 2,
        day: 31,
        minute: 5000,
        place: format!("  {}", "x".repeat(300)),
        latitude: f64::NAN,
        longitude: 400.0,
        utc_offset: 5000,
        north: -90.0,
        light: 200,
        ..noon()
    }));
    let s = doc.shadows().unwrap();
    assert_eq!((s.year, s.month, s.day, s.minute), (2027, 2, 28, 1439));
    assert_eq!(s.place.len(), 200);
    assert_eq!((s.latitude, s.longitude), (0.0, 180.0));
    assert_eq!((s.utc_offset, s.north, s.light), (840, 270.0, 100));
    doc.set_shadows(Some(ShadowSettings {
        year: 2028,
        month: 2,
        day: 31,
        ..noon()
    }));
    assert_eq!(doc.shadows().unwrap().day, 29, "a leap year");
}

#[test]
fn the_clock_reads_as_seconds_since_1970() {
    for (at, seconds) in [
        ((1970, 1, 1, 0), 0),
        ((2002, 11, 8, 13 * 60 + 30), 1_036_762_200),
        ((2024, 2, 29, 1), 1_709_164_860),
        ((2026, 11, 8, 13 * 60 + 30), 1_794_144_600),
        ((2100, 12, 31, 1439), 4_133_980_740),
    ] {
        let (year, month, day, minute) = at;
        let mut s = ShadowSettings {
            year,
            month,
            day,
            minute,
            ..noon()
        };
        assert_eq!(s.clock_seconds(), seconds, "{at:?}");
        s = noon();
        s.set_clock_seconds(seconds + 59);
        assert_eq!((s.year, s.month, s.day, s.minute), at);
    }
}

#[test]
fn a_scene_shows_the_shadows_it_was_captured_with() {
    let mut doc = Document::new();
    let plain = scene(&mut doc, "Plain");
    doc.set_shadows(Some(noon()));
    let midday = scene(&mut doc, "Midday");
    let evening = ShadowSettings {
        minute: 19 * 60,
        ..noon()
    };
    doc.set_shadows(Some(evening.clone()));

    let drift = |d: &Document, s| d.scene_drift(s, None, None).unwrap().props.display;
    assert!(drift(&doc, plain) && drift(&doc, midday));

    doc.apply_scene(midday).unwrap();
    assert_eq!(doc.shadows(), Some(&noon()));
    assert!(!drift(&doc, midday));

    // The Scene from before turns them off and keeps the place and time.
    doc.set_shadows(Some(evening.clone()));
    doc.apply_scene(plain).unwrap();
    assert_eq!(
        doc.shadows(),
        Some(&ShadowSettings {
            on: false,
            ..evening
        })
    );
    assert!(!drift(&doc, plain), "neither shows any");
}

#[test]
fn shadows_come_back_from_a_file() {
    let mut doc = Document::new();
    let plain = scene(&mut doc, "Plain");
    doc.set_shadows(Some(noon()));
    let midday = scene(&mut doc, "Midday");
    doc.set_shadows(Some(ShadowSettings {
        on: false,
        ..noon()
    }));

    let bytes = doc.save();
    let s = scan(&bytes).unwrap();
    assert_eq!(s.container, 34);
    assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
    assert_eq!(s.feature_names(), [FEATURE]);
    let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
    assert_eq!(
        decl,
        json!({ "since": "1.7.2", "rule": "keep", "claims": ["manifest.shadows"] })
    );
    let loaded = Document::load(&bytes).expect("load");
    assert_eq!(loaded.shadows(), doc.shadows());
    assert_eq!(loaded.scene(plain).unwrap().shadows, Some(None));
    assert_eq!(loaded.scene(midday).unwrap().shadows, Some(Some(noon())));
    assert!(loaded.carry().is_empty(), "the document owns the data");
    assert_eq!(loaded.save(), bytes, "round trip is byte-identical");
}

#[test]
fn a_build_without_shadows_hands_them_on() {
    let mut doc = Document::new();
    doc.set_shadows(Some(noon()));
    let bytes = doc.save();
    #[cfg(feature = "format-probe")]
    {
        let masked = Document::load_masked(&bytes, &[FEATURE]).expect("load");
        assert_eq!(masked.shadows(), None);
        assert_eq!(masked.save(), bytes);
    }
    // A Scene such a build adds has no row, and leaves the shadows alone.
    let mut loaded = Document::load(&bytes).unwrap();
    let s = scene(&mut loaded, "Later");
    let without = with_manifest(&loaded.save(), |m| m["shadows"]["scenes"] = json!([]));
    let mut loaded = Document::load(&without).unwrap();
    assert_eq!(loaded.scene(s).unwrap().shadows, None);
    loaded.apply_scene(s).unwrap();
    assert_eq!(loaded.shadows(), Some(&noon()));
}

#[test]
fn what_this_build_cannot_read_stays_a_leftover() {
    let mut doc = Document::new();
    doc.set_shadows(Some(noon()));
    scene(&mut doc, "One");
    let bytes = doc.save();
    let set =
        |k: &'static str, v: Value| with_manifest(&bytes, move |m| m["shadows"]["current"][k] = v);
    for (what, broken) in [
        ("a member of a later release", set("moon", json!(true))),
        (
            "a day the month does not have",
            set("date", json!("2026-06-31")),
        ),
        ("a date in another form", set("date", json!("2026-6-21"))),
        ("a latitude past the pole", set("latitude", json!(91))),
        ("no time", set("minute", Value::Null)),
        (
            "a Scene twice",
            with_manifest(&bytes, |m| {
                let one = m["shadows"]["scenes"][0].clone();
                m["shadows"]["scenes"].as_array_mut().unwrap().push(one);
            }),
        ),
    ] {
        let (loaded, report) = Document::load_with_report(&broken).expect(what);
        assert_eq!(loaded.shadows(), None, "{what}");
        assert!(!report.leftovers.is_empty(), "{what}: {report:?}");
        assert_eq!(
            manifest(&loaded.save())["shadows"],
            manifest(&broken)["shadows"],
            "{what}"
        );
    }
}

proptest! {
    /// Whatever is set can be saved, and comes back as it was.
    #[test]
    fn any_settings_survive_a_file(
        (year, month, day, minute) in (0u16..3000, 0u8..20, 0u8..40, 0u16..3000),
        (latitude, longitude, north) in (-200.0f64..200.0, -400.0f64..400.0, -1e3f64..1e3),
        (utc_offset, light, dark) in (-2000i32..2000, any::<u8>(), any::<u8>()),
        (on, on_faces, on_ground, soft) in any::<(bool, bool, bool, bool)>(),
        place in ".{0,260}",
    ) {
        let mut doc = Document::new();
        doc.set_shadows(Some(ShadowSettings {
            on, year, month, day, minute, place, latitude, longitude, utc_offset, north,
            on_faces, on_ground, soft, light, dark, ..noon()
        }));
        let loaded = Document::load(&doc.save()).unwrap();
        prop_assert_eq!(loaded.shadows(), doc.shadows());
        prop_assert!(loaded.carry().is_empty());
    }
}
