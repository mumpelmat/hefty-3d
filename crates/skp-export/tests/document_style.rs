// Test-only: suppress the workspace clippy.toml ban for this integration-test
// crate (no document a user keeps is built here).
#![allow(clippy::disallowed_methods)]

//! The style a document is drawn in, in a `.skp`: SketchUp's display
//! settings take what they have a setting for, the notes name the rest, and
//! a file without a style is written as before.

use kernel::Document;
use skp_export::{Target, WriteEnv, export};
use skpwright::{Model, Release};

const NOTE: &str =
    "a style's paper, pictures, ground pattern, strokes and watermarks are not kept in SketchUp";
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

fn settings(json: &str) -> serde_json::Map<String, serde_json::Value> {
    serde_json::from_str(json).unwrap()
}

const HIDDEN: &str = r##"{"faces":{"mode":"hidden"},"edges":{"show":true,"color":"#e6edf3","outline":2,"stroke":"clean"},
    "background":{"color":"#1e242c","paper":"none","picture":null},"sky":{"show":false},"ground":{"show":false}}"##;
const CHALK: &str = r##"{"faces":{"mode":"hidden"},"edges":{"stroke":"chalk"},"background":{"color":"#23402f","paper":"board"}}"##;

#[test]
fn the_active_style_sets_the_display_settings_of_every_release() {
    for target in TARGETS {
        let mut doc = Document::new();
        let id = doc.add_style("CAD", settings(HIDDEN)).unwrap();
        doc.set_active_style(Some(id)).unwrap();
        let out = export(&doc, target, env()).unwrap();
        let r = Model::parse(&out.bytes).unwrap().rendering.unwrap();
        assert_eq!(r.background, [0x1e, 0x24, 0x2c, 255], "{target:?}");
        assert_eq!(r.face_style, 1, "{target:?}");
        assert_eq!(r.edge_color, [0xe6, 0xed, 0xf3, 255], "{target:?}");
        assert!(r.profiles && !r.sky && !r.ground, "{target:?}");
        assert!(!out.simplified.iter().any(|n| n == NOTE), "{target:?}");
    }
}

#[test]
fn a_style_that_is_not_in_use_writes_nothing() {
    let plain = export(&Document::new(), Target::ByContent, env()).unwrap();
    let mut doc = Document::new();
    doc.add_style("CAD", settings(HIDDEN)).unwrap();
    let out = export(&doc, Target::ByContent, env()).unwrap();
    assert_eq!(out.bytes, plain.bytes);
}

#[test]
fn what_sketchup_has_no_setting_for_is_named() {
    let mut doc = Document::new();
    let id = doc.add_style("Chalk", settings(CHALK)).unwrap();
    doc.set_active_style(Some(id)).unwrap();
    let out = export(&doc, Target::ByContent, env()).unwrap();
    assert!(out.simplified.iter().any(|n| n == NOTE));
}
