//! The style the document is drawn in (`kernel::DocumentStyle`), as far as
//! SketchUp's display settings go: the coloring of faces, edges and
//! profiles, background, sky, ground and the section cut.
//!
//! The kernel keeps a style's settings as JSON without reading them. This
//! module reads the members it can write; one that is missing or of another
//! shape leaves the setting the file has. What SketchUp has no setting for
//! (a paper, a picture, a stroke, a watermark) is named in the notes.

use serde_json::{Map, Value};
use skpwright::RenderingOptions;

/// The note for what a style draws and SketchUp's settings do not hold.
pub(crate) const STYLE_NOTE: &str =
    "a style's paper, pictures, ground pattern, strokes and watermarks are not kept in SketchUp";

fn color(v: Option<&Value>) -> Option<[u8; 3]> {
    let hex = v?.as_str()?.strip_prefix('#')?;
    if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let n = u32::from_str_radix(hex, 16).ok()?;
    Some([(n >> 16) as u8, (n >> 8) as u8, n as u8])
}

fn opaque(c: [u8; 3]) -> [u8; 4] {
    [c[0], c[1], c[2], 255]
}

/// Set what `settings` says into `r`. Answers whether the style draws
/// something the settings of SketchUp cannot say.
pub(crate) fn document_style_into(r: &mut RenderingOptions, settings: &Map<String, Value>) -> bool {
    let part = |name: &str| settings.get(name).and_then(Value::as_object);
    let flag = |o: &Map<String, Value>, name: &str| o.get(name).and_then(Value::as_bool);
    let text = |o: &Map<String, Value>, name: &str| {
        o.get(name).and_then(Value::as_str).map(str::to_string)
    };
    let mut left_out = false;

    if let Some(faces) = part("faces") {
        match text(faces, "mode").as_deref() {
            Some("material") => {
                r.face_style = 2;
                r.textures = true;
                r.color_by_layer = false;
            }
            Some("tag") => {
                r.face_style = 2;
                r.color_by_layer = true;
            }
            Some("single") => r.face_style = 5,
            Some("hidden") => r.face_style = 1,
            // Color by axis has no counterpart for faces.
            Some(_) => left_out = true,
            None => {}
        }
        if let Some(c) = color(faces.get("front")) {
            r.front_color = opaque(c);
        }
        if let Some(c) = color(faces.get("back")) {
            r.back_color = opaque(c);
        }
    }
    if let Some(edges) = part("edges") {
        if let Some(show) = flag(edges, "show") {
            r.edges = show;
            r.edges_mode = None;
        }
        if let Some(c) = color(edges.get("color")) {
            r.edge_color = opaque(c);
        }
        if let Some(by_axis) = flag(edges, "byAxis") {
            r.edge_color_mode = if by_axis { 2 } else { 1 };
        }
        if let Some(outline) = edges.get("outline").and_then(Value::as_f64) {
            r.profiles = outline > 0.0;
            if r.profiles {
                r.profiles_width = outline.round().clamp(1.0, 12.0) as u32;
            }
        }
        left_out |= text(edges, "stroke").is_some_and(|s| s != "clean");
    }
    if let Some(background) = part("background") {
        if let Some(c) = color(background.get("color")) {
            r.background = opaque(c);
        }
        left_out |= text(background, "paper").is_some_and(|p| p != "none")
            || background.get("picture").is_some_and(Value::is_object);
    }
    if let Some(sky) = part("sky") {
        if let Some(show) = flag(sky, "show") {
            r.sky = show;
        }
        if let Some(c) = color(sky.get("color")) {
            r.sky_color = opaque(c);
        }
        if let (true, Some(c)) = (r.sky, color(sky.get("horizon"))) {
            r.horizon_color = Some(opaque(c));
        }
    }
    if let Some(ground) = part("ground") {
        if let Some(show) = flag(ground, "show") {
            r.ground = show;
        }
        if let Some(c) = color(ground.get("color")) {
            r.ground_color = opaque(c);
        }
        if let Some(o) = ground.get("opacity").and_then(Value::as_f64) {
            r.ground_transparency = ((1.0 - o.clamp(0.0, 1.0)) * 100.0).round() as u32;
        }
        left_out |= r.ground && text(ground, "pattern").is_some_and(|p| p != "none");
    }
    // The axes on or off; SketchUp has no colors for them in a style.
    if let Some(show) = part("axes").and_then(|a| flag(a, "show")) {
        r.model_axes = show;
    }
    if let Some(section) = part("section") {
        if let Some(c) = color(section.get("color")) {
            r.section_cut_color = opaque(c);
        }
        if let Some(w) = section.get("width").and_then(Value::as_f64) {
            r.section_cut_width = w.round().clamp(1.0, 12.0) as u32;
        }
        match section.get("fill") {
            Some(Value::Null) => r.section_fill = Some(false),
            fill => {
                if let Some(c) = color(fill) {
                    r.section_fill = Some(true);
                    r.section_fill_color = Some(opaque(c));
                }
            }
        }
    }
    left_out
        || settings
            .get("watermarks")
            .and_then(Value::as_array)
            .is_some_and(|w| !w.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(json: &str) -> (RenderingOptions, bool) {
        let mut r = RenderingOptions::sketchup_default();
        let settings = serde_json::from_str::<Value>(json).unwrap();
        let left_out = document_style_into(&mut r, settings.as_object().unwrap());
        (r, left_out)
    }

    #[test]
    fn a_style_sets_what_sketchup_has_a_setting_for() {
        let (r, left_out) = read(
            r##"{"faces":{"mode":"single","front":"#102030","back":"#405060"},
                "edges":{"show":true,"color":"#0000ff","byAxis":false,"outline":2.6,"stroke":"clean"},
                "background":{"color":"#ffeedd","paper":"none","picture":null},
                "sky":{"show":true,"color":"#112233","horizon":"#445566"},
                "ground":{"show":true,"color":"#778899","pattern":"none","opacity":0.25},
                "axes":{"show":false,"x":null},
                "section":{"color":"#ff0000","width":4,"fill":"#00ff00"},"watermarks":[]}"##,
        );
        assert!(!left_out);
        assert_eq!(r.face_style, 5);
        assert_eq!(r.front_color, [16, 32, 48, 255]);
        assert_eq!(r.back_color, [64, 80, 96, 255]);
        assert_eq!((r.edge_color, r.edge_color_mode), ([0, 0, 255, 255], 1));
        assert_eq!((r.profiles, r.profiles_width), (true, 3));
        assert_eq!(r.background, [255, 238, 221, 255]);
        assert!(r.sky && r.ground);
        assert_eq!(r.horizon_color, Some([68, 85, 102, 255]));
        assert_eq!(r.ground_transparency, 75);
        assert_eq!(r.section_cut_color, [255, 0, 0, 255]);
        assert!(!r.model_axes);
        assert_eq!(r.section_cut_width, 4);
        assert_eq!(r.section_fill, Some(true));
        assert_eq!(r.section_fill_color, Some([0, 255, 0, 255]));
    }

    #[test]
    fn members_that_are_missing_or_unknown_leave_the_file_as_it_is() {
        let plain = RenderingOptions::sketchup_default();
        for json in [
            "{}",
            r##"{"faces":7,"edges":{"color":"blue"},"later":{"a":1}}"##,
        ] {
            let (r, left_out) = read(json);
            assert!(!left_out);
            assert_eq!(r, plain);
        }
    }

    #[test]
    fn what_sketchup_cannot_show_is_said() {
        for json in [
            r#"{"faces":{"mode":"axis"}}"#,
            r#"{"edges":{"stroke":"chalk"}}"#,
            r#"{"background":{"paper":"grid"}}"#,
            r#"{"background":{"picture":{"image":"a.png"}}}"#,
            r#"{"ground":{"show":true,"pattern":"grass"}}"#,
            r#"{"watermarks":[{"image":"a.png"}]}"#,
        ] {
            assert!(read(json).1, "{json}");
        }
    }
}
