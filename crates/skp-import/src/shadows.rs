//! SketchUp's shadow settings as Hew's (`kernel::ShadowSettings`).
//!
//! SketchUp stores the date and time as the place's clock would show them,
//! written as if it were UTC, and north as a direction in the model.

use kernel::ShadowSettings;
use skpwright::{SceneProperties, ShadowInfo};

/// Where SketchUp puts a model nobody gave a place: latitude, longitude.
const UNPLACED: (f64, f64) = (40.018309, -105.242139);

/// Whether `s` names a place someone chose.
fn placed(s: &ShadowInfo) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() < 1e-3;
    let unset = near(s.latitude, 0.0) && near(s.longitude, 0.0);
    !(unset || near(s.latitude, UNPLACED.0) && near(s.longitude, UNPLACED.1))
}

fn settings(s: &ShadowInfo) -> ShadowSettings {
    let mut out = ShadowSettings {
        on: s.displayed,
        year: 1970,
        month: 1,
        day: 1,
        minute: 0,
        place: s.city.clone(),
        country: s.country.clone(),
        latitude: s.latitude,
        longitude: s.longitude,
        utc_offset: (s.tz_offset_h * 60.0).round() as i32,
        daylight_saving: s.daylight_saving,
        north: kernel::trig::atan2(s.north[0], s.north[1]).to_degrees(),
        on_faces: s.on_faces,
        on_ground: s.on_ground,
        // SketchUp has no such choice.
        soft: true,
        light: u8::try_from(s.light).unwrap_or(100),
        dark: u8::try_from(s.dark).unwrap_or(100),
    };
    out.set_clock_seconds(s.time);
    out.usable()
}

/// The shadows of `model` and of each of its scenes. Nothing for a file
/// that shows none anywhere and stands where SketchUp puts every new model:
/// it says nothing about the sun.
pub(crate) fn of(
    model: &skpwright::Model,
) -> (Option<ShadowSettings>, Vec<Option<ShadowSettings>>) {
    let scenes: Vec<Option<&ShadowInfo>> = model
        .scenes
        .iter()
        .map(|s| {
            s.shadows
                .as_ref()
                .filter(|_| s.saved.has(SceneProperties::SHADOWS))
        })
        .collect();
    let own = model.shadows.as_ref();
    let says = |s: &ShadowInfo| s.displayed || placed(s);
    if !own
        .into_iter()
        .chain(scenes.iter().copied().flatten())
        .any(says)
    {
        return (None, Vec::new());
    }
    let current = own.or(scenes.iter().copied().flatten().next());
    (
        current.map(settings),
        scenes.into_iter().map(|s| s.map(settings)).collect(),
    )
}
