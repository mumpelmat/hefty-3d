//! Hew's sun shadows as SketchUp's settings (`skp-import`'s `shadows.rs` is
//! the way back).

use kernel::ShadowSettings;
use skpwright::{Model, RenderingOptions, SceneProperties, ShadowInfo};

/// `s` as SketchUp's settings, over `base`: what Hew has no setting for
/// (shadows of edges, the sun for shading, whether north is drawn) stays as
/// `base` has it, or as in a new SketchUp document.
pub(crate) fn info(s: &ShadowSettings, base: Option<&ShadowInfo>) -> ShadowInfo {
    let mut out = base.cloned().unwrap_or_default();
    out.time = s.clock_seconds();
    out.city = s.place.clone();
    out.country = s.country.clone();
    out.latitude = s.latitude;
    out.longitude = s.longitude;
    out.tz_offset_h = f64::from(s.utc_offset) / 60.0;
    out.daylight_saving = s.daylight_saving;
    out.displayed = s.on;
    out.on_faces = s.on_faces;
    out.on_ground = s.on_ground;
    out.light = u32::from(s.light);
    out.dark = u32::from(s.dark);
    let north = s.north.to_radians();
    out.north = if s.north == 0.0 {
        [0.0, 1.0, 0.0]
    } else {
        [kernel::trig::sin(north), kernel::trig::cos(north), 0.0]
    };
    out
}

/// `model` for the containers up to SketchUp 2020, which keep a scene's
/// shadow switch among its display settings: a scene that shows shadows
/// other than the model does, and saves no look, gets the model's look to
/// hold the switch. `None` when no scene needs it.
pub(crate) fn switched_with_the_style(model: &Model) -> Option<Model> {
    let shown = model.shadows.as_ref().is_some_and(|s| s.displayed);
    let needs = |s: &skpwright::Scene| {
        s.rendering.is_none() && s.shadows.as_ref().is_some_and(|i| i.displayed != shown)
    };
    if !model.scenes.iter().any(needs) {
        return None;
    }
    let mut out = model.clone();
    let look = model
        .rendering
        .clone()
        .unwrap_or_else(RenderingOptions::sketchup_default);
    for s in out.scenes.iter_mut().filter(|s| needs(s)) {
        s.rendering = Some(look.clone());
        s.saved.0 |= SceneProperties::STYLE_AND_FOG;
    }
    Some(out)
}
