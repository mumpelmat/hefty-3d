//! Executable specs for styles (`kernel::DocumentStyle`) and the
//! `hefty-styles` feature (HEW_FILE_FORMAT.md, Defined features and §4.17).

use crate::common;

use common::format_scan::{self as raw, scan};
use kernel::{DisplayState, Document, DocumentError, SceneProps};
use serde_json::{Map, Value, json};

const FEATURE: &str = "hefty-styles";

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nnot really a picture, one";
const JPG: &[u8] = b"\xff\xd8\xffnot really a picture, two";

fn settings(v: Value) -> Map<String, Value> {
    v.as_object().unwrap().clone()
}

fn blueprint() -> Map<String, Value> {
    settings(json!({ "background": { "color": "#1f4e8c" }, "edges": { "width": 1.5 } }))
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

fn entries(bytes: &[u8]) -> Vec<String> {
    let zip = raw::read_zip(bytes).unwrap();
    zip.into_iter().map(|(n, _)| n).collect()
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

// ------------------------------------------------------------ the document

#[test]
fn a_document_starts_without_a_style_and_writes_nothing_of_them() {
    let mut doc = Document::new();
    assert!(doc.styles().list().is_empty());
    assert_eq!(doc.styles().active(), None);
    scene(&mut doc, "Plain");
    let bytes = doc.save();
    assert_eq!(scan(&bytes).unwrap().container, 33);
    // A picture alone is no style.
    doc.add_style_image(PNG).unwrap();
    assert_eq!(doc.save(), bytes);
}

#[test]
fn styles_are_added_changed_activated_and_deleted() {
    let mut doc = Document::new();
    let a = doc.add_style("Blueprint", blueprint()).unwrap();
    let b = doc.add_style(" Blueprint ", Map::new()).unwrap();
    assert_ne!(a, b);
    let names = |d: &Document| -> Vec<String> {
        d.styles().list().iter().map(|s| s.name.clone()).collect()
    };
    assert_eq!(names(&doc), ["Blueprint", "Blueprint 2"]);
    assert_eq!(doc.styles().active(), None, "adding one shows nothing yet");

    doc.set_active_style(Some(b)).unwrap();
    doc.update_style(b, Some("Chalk"), None).unwrap();
    // Its own name is no clash.
    doc.update_style(b, Some("Chalk"), Some(blueprint()))
        .unwrap();
    assert_eq!(names(&doc), ["Blueprint", "Chalk"]);
    assert_eq!(doc.styles().get(b).unwrap().settings, blueprint());

    doc.remove_style(b).unwrap();
    assert_eq!(doc.styles().active(), None);
    // An id is not given out twice.
    let c = doc.add_style("Third", Map::new()).unwrap();
    assert!(c != a && c != b);
}

#[test]
fn what_cannot_be_stored_is_refused_and_changes_nothing() {
    let mut doc = Document::new();
    let a = doc.add_style("One", blueprint()).unwrap();
    let before = doc.styles().clone();
    let deep = (0..40).fold(json!(1), |v, _| json!([v]));
    let long = "x".repeat(300_000);
    for (name, s) in [
        ("  ", json!({})),
        (&"n".repeat(201), json!({})),
        ("Deep", json!({ "a": deep })),
        ("Long", json!({ "a": long })),
    ] {
        let s = settings(s);
        assert!(matches!(
            doc.add_style(name, s.clone()),
            Err(DocumentError::InvalidStyle { .. })
        ));
        assert!(matches!(
            doc.update_style(a, Some(name), Some(s)),
            Err(DocumentError::InvalidStyle { .. })
        ));
    }
    assert!(matches!(
        doc.add_style_image(b"GIF89a"),
        Err(DocumentError::InvalidStyle { .. })
    ));
    assert_eq!(doc.remove_style(99), Err(DocumentError::UnknownStyle));
    assert_eq!(
        doc.set_active_style(Some(99)),
        Err(DocumentError::UnknownStyle)
    );
    assert_eq!(
        doc.update_style(99, None, None),
        Err(DocumentError::UnknownStyle)
    );
    assert_eq!(*doc.styles(), before);
}

#[test]
fn a_style_is_view_state() {
    let mut doc = Document::new();
    let hash = doc.state_hash();
    let id = doc.add_style("Blueprint", blueprint()).unwrap();
    doc.set_active_style(Some(id)).unwrap();
    assert_eq!(doc.state_hash(), hash);
    assert!(!doc.can_undo());
}

// --------------------------------------------------------------- the Scenes

#[test]
fn a_scene_shows_the_style_it_was_captured_with() {
    let mut doc = Document::new();
    let plain = scene(&mut doc, "Plain");
    let id = doc.add_style("Blueprint", blueprint()).unwrap();
    doc.set_active_style(Some(id)).unwrap();
    let blue = scene(&mut doc, "Blue");

    let drift = |d: &Document, s| d.scene_drift(s, None, None).unwrap().props.display;
    assert!(drift(&doc, plain));
    assert!(!drift(&doc, blue));

    doc.apply_scene(plain).unwrap();
    assert_eq!(doc.styles().active(), None);
    doc.apply_scene(blue).unwrap();
    assert_eq!(doc.styles().active(), Some(id));

    // Deleting the style leaves the Scene with Hew's own look.
    doc.remove_style(id).unwrap();
    assert_eq!(doc.scene(blue).unwrap().style, Some(None));
    doc.apply_scene(blue).unwrap();
}

// ----------------------------------------------------------------- the file

#[test]
fn styles_and_their_pictures_come_back_from_a_file() {
    let mut doc = Document::new();
    let plain = scene(&mut doc, "Plain");
    let png = doc.add_style_image(PNG).unwrap();
    assert_eq!(doc.add_style_image(PNG).unwrap(), png, "stored once");
    let jpg = doc.add_style_image(JPG).unwrap();
    let unused = doc.add_style_image(b"\xff\xd8\xffunused").unwrap();
    let with_pictures = settings(json!({
        "background": { "picture": { "image": png } },
        "watermarks": [{ "image": jpg, "opacity": 0.5 }],
        // A setting of a later release, handed on as it is.
        "glitter": { "amount": 11 },
    }));
    let a = doc.add_style("Workshop", with_pictures.clone()).unwrap();
    doc.add_style("Blueprint", blueprint()).unwrap();
    doc.set_active_style(Some(a)).unwrap();
    let shop = scene(&mut doc, "Shop");

    let bytes = doc.save();
    let s = scan(&bytes).unwrap();
    assert_eq!(s.container, 34);
    assert_eq!(s.needs_hew.as_deref(), Some("1.5.1"));
    assert_eq!(s.feature_names(), [FEATURE]);
    let decl: Value = serde_json::from_str(&s.features[0].1).unwrap();
    assert_eq!(
        decl,
        json!({ "since": "1.7.0", "rule": "keep", "claims": ["entry:styles/", "manifest.styles"] })
    );
    let files = entries(&bytes);
    assert!(files.contains(&format!("styles/{png}")) && files.contains(&format!("styles/{jpg}")));
    assert!(!files.iter().any(|f| f.contains(&unused)), "{files:?}");

    let loaded = Document::load(&bytes).expect("load");
    assert_eq!(loaded.styles().list(), doc.styles().list());
    assert_eq!(loaded.styles().active(), Some(a));
    assert_eq!(loaded.styles().image(&png), Some(PNG));
    assert_eq!(loaded.styles().image(&jpg), Some(JPG));
    assert_eq!(loaded.scene(plain).unwrap().style, Some(None));
    assert_eq!(loaded.scene(shop).unwrap().style, Some(Some(a)));
    assert!(loaded.carry().is_empty(), "the document owns the data");
    assert_eq!(loaded.save(), bytes, "round trip is byte-identical");

    // Without its last style the document is a plain one again.
    let mut plain_again = loaded;
    for s in plain_again.styles().clone().list() {
        plain_again.remove_style(s.id).unwrap();
    }
    assert_eq!(scan(&plain_again.save()).unwrap().container, 33);
}

#[test]
fn a_build_without_styles_hands_them_on() {
    let mut doc = Document::new();
    let png = doc.add_style_image(PNG).unwrap();
    let id = doc
        .add_style(
            "Workshop",
            settings(json!({ "background": { "image": png } })),
        )
        .unwrap();
    doc.set_active_style(Some(id)).unwrap();
    let bytes = doc.save();
    #[cfg(feature = "format-probe")]
    {
        let masked = Document::load_masked(&bytes, &[FEATURE]).expect("load");
        assert!(masked.styles().list().is_empty());
        assert_eq!(masked.save(), bytes);
    }
    // A Scene such a build adds has no row, and leaves the style alone.
    let added = with_manifest(&bytes, |m| {
        m["styles"]["scenes"] = json!([]);
    });
    let mut loaded = Document::load(&added).unwrap();
    let s = scene(&mut loaded, "Later");
    let without = with_manifest(&loaded.save(), |m| m["styles"]["scenes"] = json!([]));
    let mut loaded = Document::load(&without).unwrap();
    assert_eq!(loaded.scene(s).unwrap().style, None);
    loaded.apply_scene(s).unwrap();
    assert_eq!(loaded.styles().active(), Some(id));
}

#[test]
fn what_this_build_cannot_read_stays_a_leftover() {
    let mut doc = Document::new();
    let png = doc.add_style_image(PNG).unwrap();
    doc.add_style("Workshop", settings(json!({ "image": png })))
        .unwrap();
    let bytes = doc.save();
    for (what, broken) in [
        (
            "no list",
            with_manifest(&bytes, |m| m["styles"] = json!({ "styles": 1 })),
        ),
        (
            "unknown active style",
            with_manifest(&bytes, |m| m["styles"]["active"] = json!(77)),
        ),
        (
            "id twice",
            with_manifest(&bytes, |m| {
                let one = m["styles"]["styles"][0].clone();
                m["styles"]["styles"].as_array_mut().unwrap().push(one);
            }),
        ),
        (
            "empty name",
            with_manifest(&bytes, |m| m["styles"]["styles"][0]["name"] = json!(" ")),
        ),
    ] {
        let (loaded, report) = Document::load_with_report(&broken).expect(what);
        assert!(loaded.styles().list().is_empty(), "{what}");
        assert!(!report.leftovers.is_empty(), "{what}: {report:?}");
        assert_eq!(
            manifest(&loaded.save())["styles"],
            manifest(&broken)["styles"],
            "{what}"
        );
    }
    // A picture that is not what its name says is no picture of a style.
    let mut zip = raw::read_zip(&bytes).unwrap();
    zip.iter_mut()
        .find(|(n, _)| n.starts_with("styles/"))
        .unwrap()
        .1 = JPG.to_vec();
    let loaded = Document::load(&raw::write_zip(&zip)).unwrap();
    assert_eq!(loaded.styles().list().len(), 1);
    assert_eq!(loaded.styles().image(&png), None);
}
