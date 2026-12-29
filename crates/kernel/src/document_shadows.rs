//! Sun shadows (HEW_FILE_FORMAT.md §4.18): whether the model casts them,
//! the date, the time and the place the sun is taken from, and how they
//! look. A Scene that captured the display remembers its own.
//!
//! The kernel stores these settings and computes nothing from them. View
//! state like the camera (`camera.rs`): persisted with the document, never
//! part of undo history, and left out of
//! [`Document::state_hash`](crate::Document::state_hash). In the file it is
//! the `hefty-shadows` feature (`carry.rs`), written only by a document that
//! has used them, so a place is in no file whose author never chose one.

use serde_json::{Map, Value, json};

use crate::document::Document;

/// Longest place or country, in characters.
pub const MAX_PLACE_CHARS: usize = 200;
/// The years a date can be in.
pub const SHADOW_YEARS: std::ops::RangeInclusive<u16> = 1970..=2100;
/// Largest distance of a place's clock from UTC, in minutes.
const MAX_UTC_OFFSET: i32 = 14 * 60;

/// How the sun shadows of a document are set.
#[derive(Debug, Clone, PartialEq)]
pub struct ShadowSettings {
    /// Whether shadows are shown.
    pub on: bool,
    pub year: u16,
    /// 1 to 12.
    pub month: u8,
    /// 1 to the length of the month.
    pub day: u8,
    /// What the clock at the place shows, in minutes since midnight.
    pub minute: u16,
    /// The place's name; may be empty.
    pub place: String,
    pub country: String,
    /// Degrees, north positive.
    pub latitude: f64,
    /// Degrees, east positive.
    pub longitude: f64,
    /// The place's standard time, in minutes east of UTC.
    pub utc_offset: i32,
    /// Whether the clock is an hour ahead of standard time.
    pub daylight_saving: bool,
    /// Where north is: degrees clockwise from the model's +Y, seen from
    /// above, in `0..360`.
    pub north: f64,
    /// Whether shadows fall on the model.
    pub on_faces: bool,
    /// Whether shadows fall on the ground.
    pub on_ground: bool,
    /// Soft edges, or hard ones.
    pub soft: bool,
    /// The brightness of what the sun lights, 0 to 100.
    pub light: u8,
    /// The brightness of what lies in shadow, 0 to 100.
    pub dark: u8,
}

/// The days of `month` in `year`.
fn days_in(year: u16, month: u8) -> u8 {
    match month {
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => {
            29
        }
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

fn finite_or(v: f64, or: f64) -> f64 {
    if v.is_finite() { v } else { or }
}

impl ShadowSettings {
    /// These settings with every value brought into its range.
    pub fn usable(mut self) -> Self {
        let short = |s: &str| {
            let cut: String = s.trim().chars().take(MAX_PLACE_CHARS).collect();
            cut.trim_end().to_string()
        };
        self.year = self.year.clamp(*SHADOW_YEARS.start(), *SHADOW_YEARS.end());
        self.month = self.month.clamp(1, 12);
        self.day = self.day.clamp(1, days_in(self.year, self.month));
        self.minute = self.minute.min(24 * 60 - 1);
        self.place = short(&self.place);
        self.country = short(&self.country);
        self.latitude = finite_or(self.latitude, 0.0).clamp(-90.0, 90.0);
        self.longitude = finite_or(self.longitude, 0.0).clamp(-180.0, 180.0);
        self.utc_offset = self.utc_offset.clamp(-MAX_UTC_OFFSET, MAX_UTC_OFFSET);
        self.north = finite_or(self.north, 0.0).rem_euclid(360.0);
        // A tiny negative angle wraps to 360 itself.
        if self.north >= 360.0 {
            self.north = 0.0;
        }
        self.light = self.light.min(100);
        self.dark = self.dark.min(100);
        self
    }

    /// The date and time as seconds since 1970, the place's clock read as if
    /// it showed UTC. This is how SketchUp stores them.
    pub fn clock_seconds(&self) -> u32 {
        let days = (1970..self.year)
            .map(|y| (1..=12).map(|m| u32::from(days_in(y, m))).sum::<u32>())
            .sum::<u32>()
            + (1..self.month)
                .map(|m| u32::from(days_in(self.year, m)))
                .sum::<u32>()
            + u32::from(self.day.max(1) - 1);
        (days * 24 * 60 + u32::from(self.minute)) * 60
    }

    /// Sets the date and time from [`Self::clock_seconds`]'s form; seconds
    /// past the full minute are dropped.
    pub fn set_clock_seconds(&mut self, seconds: u32) {
        let minutes = seconds / 60;
        self.minute = (minutes % (24 * 60)) as u16;
        let mut days = minutes / (24 * 60);
        (self.year, self.month) = (1970, 1);
        loop {
            let length = u32::from(days_in(self.year, self.month));
            if days < length {
                break;
            }
            days -= length;
            self.month += 1;
            if self.month > 12 {
                self.month = 1;
                self.year += 1;
            }
        }
        self.day = days as u8 + 1;
    }

    /// The settings as the file and the app have them.
    pub fn to_json(&self) -> Value {
        json!({
            "on": self.on,
            "date": format!("{:04}-{:02}-{:02}", self.year, self.month, self.day),
            "minute": self.minute,
            "place": self.place,
            "country": self.country,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "utc_offset": self.utc_offset,
            "daylight_saving": self.daylight_saving,
            "north": self.north,
            "on_faces": self.on_faces,
            "on_ground": self.on_ground,
            "soft": self.soft,
            "light": self.light,
            "dark": self.dark,
        })
    }

    /// Reads [`Self::to_json`]'s form. `None` for anything else: a member
    /// missing, unknown or out of its range.
    pub fn from_json(v: &Value) -> Option<Self> {
        let m: &Map<String, Value> = v.as_object()?;
        let flag = |k: &str| m.get(k)?.as_bool();
        let number = |k: &str| m.get(k)?.as_f64();
        let text = |k: &str| m.get(k)?.as_str().map(str::to_string);
        let small = |k: &str| u8::try_from(m.get(k)?.as_u64()?).ok();
        let date = m.get("date")?.as_str()?;
        let mut parts = date.split('-');
        let year = parts.next()?.parse().ok()?;
        let month = parts.next()?.parse().ok()?;
        let day = parts.next()?.parse().ok()?;
        let read = ShadowSettings {
            on: flag("on")?,
            year,
            month,
            day,
            minute: u16::try_from(m.get("minute")?.as_u64()?).ok()?,
            place: text("place")?,
            country: text("country")?,
            latitude: number("latitude")?,
            longitude: number("longitude")?,
            utc_offset: i32::try_from(m.get("utc_offset")?.as_i64()?).ok()?,
            daylight_saving: flag("daylight_saving")?,
            north: number("north")?,
            on_faces: flag("on_faces")?,
            on_ground: flag("on_ground")?,
            soft: flag("soft")?,
            light: small("light")?,
            dark: small("dark")?,
        };
        let same = read.to_json();
        let written = same.as_object().expect("an object");
        (read.clone().usable() == read && written.len() == m.len() && written["date"] == m["date"])
            .then_some(read)
    }

    /// Whether a view drawn with `self` looks as one drawn with `other`:
    /// two that show no shadows do, whatever else they say.
    fn shows_as(&self, other: &Self) -> bool {
        self == other || !(self.on || other.on)
    }
}

impl Document {
    /// The document's shadow settings; `None` while it has never used them.
    pub fn shadows(&self) -> Option<&ShadowSettings> {
        self.shadows.as_ref()
    }

    /// Sets the shadows, each value brought into its range, or (`None`)
    /// forgets them. Not undoable.
    pub fn set_shadows(&mut self, shadows: Option<ShadowSettings>) {
        self.shadows = shadows.map(ShadowSettings::usable);
    }

    /// Shows the shadows a Scene captured. One captured before the document
    /// had any turns them off and leaves the rest as it is.
    pub(crate) fn apply_scene_shadows(&mut self, captured: &Option<ShadowSettings>) {
        match (captured, &mut self.shadows) {
            (Some(s), _) => self.shadows = Some(s.clone()),
            (None, Some(live)) => live.on = false,
            (None, None) => {}
        }
    }

    /// Whether the document shows other shadows than a Scene captured.
    pub(crate) fn shadows_drifted(&self, captured: &Option<ShadowSettings>) -> bool {
        match (captured, &self.shadows) {
            (Some(a), Some(b)) => !a.shows_as(b),
            (Some(s), None) | (None, Some(s)) => s.on,
            (None, None) => false,
        }
    }

    /// The text a save writes of the shadows, or `None` for a document that
    /// has none.
    pub(crate) fn shadows_feature_text(&self) -> Option<String> {
        let scenes: Vec<(u64, Option<ShadowSettings>)> = self
            .scenes
            .iter()
            .filter_map(|s| s.shadows.clone().map(|captured| (s.sid, captured)))
            .collect();
        if self.shadows.is_none() && scenes.iter().all(|(_, s)| s.is_none()) {
            return None;
        }
        Some(
            ShadowsFeature {
                current: self.shadows.clone(),
                scenes,
            }
            .to_text(),
        )
    }

    /// Puts what a file held into place. In a file without shadows, a Scene
    /// that captured the display shows none. In one with them, a Scene it
    /// has no row for (an older release added it) leaves them alone. Run
    /// once, at the end of a load.
    pub(crate) fn settle_shadows(&mut self, feature: Option<ShadowsFeature>) {
        let Some(feature) = feature else {
            for scene in &mut self.scenes {
                scene.shadows = scene.display.is_some().then_some(None);
            }
            return;
        };
        self.shadows = feature.current;
        for scene in &mut self.scenes {
            scene.shadows = feature
                .scenes
                .iter()
                .find(|(sid, _)| *sid == scene.sid)
                .map(|(_, s)| s.clone());
        }
    }
}

/// The data of the `hefty-shadows` feature: the top-level `shadows` key.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ShadowsFeature {
    pub current: Option<ShadowSettings>,
    /// By Scene sid, what the Scene shows.
    pub scenes: Vec<(u64, Option<ShadowSettings>)>,
}

impl ShadowsFeature {
    /// The compact JSON text of the key:
    /// `{"current":{…}|null,"scenes":[{"shadows":{…}|null,"sid"}]}`.
    pub(crate) fn to_text(&self) -> String {
        let one = |s: &Option<ShadowSettings>| s.as_ref().map(ShadowSettings::to_json);
        let scenes: Vec<Value> = self
            .scenes
            .iter()
            .map(|(sid, s)| json!({ "sid": sid, "shadows": one(s) }))
            .collect();
        json!({ "current": one(&self.current), "scenes": scenes }).to_string()
    }

    /// Reads [`Self::to_text`]'s form. `None` for anything else, a Scene
    /// listed twice included.
    pub(crate) fn parse(raw: &str) -> Option<ShadowsFeature> {
        let v: Value = serde_json::from_str(raw).ok()?;
        let one = |v: &Value| match v {
            Value::Null => Some(None),
            v => ShadowSettings::from_json(v).map(Some),
        };
        let mut scenes: Vec<(u64, Option<ShadowSettings>)> = Vec::new();
        for s in v.get("scenes")?.as_array()? {
            let sid = s.get("sid")?.as_u64()?;
            if scenes.iter().any(|(o, _)| *o == sid) {
                return None;
            }
            scenes.push((sid, one(s.get("shadows")?)?));
        }
        Some(ShadowsFeature {
            current: one(v.get("current")?)?,
            scenes,
        })
    }
}
