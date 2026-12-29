//! Sun shadows across the wasm boundary (HEW_FILE_FORMAT.md §4.18,
//! `kernel::ShadowSettings`), as the JSON object the file holds. View state,
//! never an undo step.

use wasm_bindgen::prelude::*;

use crate::{ApiError, Scene, recording};

#[wasm_bindgen]
impl Scene {
    /// The document's shadow settings as JSON, or `undefined` while it has
    /// never used them.
    pub fn shadows_json(&self) -> Option<String> {
        self.doc.shadows().map(|s| s.to_json().to_string())
    }

    /// Sets the shadows, or (`undefined`) forgets them.
    ///
    /// # Errors
    /// `BadShadows` when `json` is not the form [`Scene::shadows_json`]
    /// gives; nothing changes.
    pub fn set_shadows_json(&mut self, json: Option<String>) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        let shadows = json
            .as_deref()
            .map(|text| {
                serde_json::from_str(text)
                    .ok()
                    .and_then(|v| kernel::ShadowSettings::from_json(&v))
                    .ok_or_else(|| ApiError("BadShadows: not a shadow setting".into()))
            })
            .transpose()?;
        self.doc.set_shadows(shadows);
        recording::record(recording::RecordedCall::SetShadows { json });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOON: &str = r#"{"on":true,"date":"2026-06-21","minute":720,"place":"Oslo","country":"Norway","latitude":59.91,"longitude":10.75,"utc_offset":60,"daylight_saving":true,"north":0,"on_faces":true,"on_ground":true,"soft":true,"light":80,"dark":45}"#;

    #[test]
    fn shadows_are_set_read_replayed_and_forgotten() {
        let mut s = Scene::new();
        assert_eq!(s.shadows_json(), None);
        s.start_recording();
        s.set_shadows_json(Some(NOON.into())).unwrap();
        let read: serde_json::Value = serde_json::from_str(&s.shadows_json().unwrap()).unwrap();
        assert_eq!(read["place"], "Oslo");
        let bad = s.set_shadows_json(Some(r#"{"on":true}"#.into()));
        assert!(bad.unwrap_err().0.contains("BadShadows"));
        assert!(s.shadows_json().is_some(), "nothing changed");
        s.stop_recording();
        let calls = s.take_recording();

        let mut again = Scene::new();
        again.replay(&calls).unwrap();
        assert_eq!(again.shadows_json(), s.shadows_json());
        s.set_shadows_json(None).unwrap();
        assert_eq!(s.shadows_json(), None);
    }
}
