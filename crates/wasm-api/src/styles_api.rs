//! Styles across the wasm boundary (HEW_FILE_FORMAT.md §4.17,
//! `kernel::DocumentStyles`): how the model is drawn. View state, never an
//! undo step.
//!
//! The settings of a style cross as the JSON object the file holds; nothing
//! here reads them. Pictures cross as bytes and are named by the kernel.

use kernel::Document;
use serde_json::{Map, Value, json};
use wasm_bindgen::prelude::*;

use crate::{ApiError, Scene, api_err, apply_library_meta, doc_err, recording};

/// A settings object from its JSON text.
fn settings_from_json(text: &str) -> Result<Map<String, Value>, ApiError> {
    match serde_json::from_str(text) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(_) => Err(ApiError("BadStyle: the settings are not an object".into())),
        Err(e) => Err(ApiError(format!("BadStyle: malformed settings: {e}"))),
    }
}

/// Copies the style `id` of `from`, with its pictures, into `to`. A style of
/// the same name and settings that `to` already has is taken instead.
/// Returns its id in `to`.
fn copy_style(from: &Document, id: u64, to: &mut Document) -> Result<u64, ApiError> {
    let style = from
        .styles()
        .get(id)
        .ok_or_else(|| doc_err(kernel::DocumentError::UnknownStyle))?;
    for name in style.images() {
        // A picture is named by its bytes, so it keeps its name.
        if let Some(bytes) = from.styles().image(&name) {
            to.add_style_image(bytes).map_err(doc_err)?;
        }
    }
    let same = to
        .styles()
        .list()
        .iter()
        .find(|s| s.name == style.name && s.settings == style.settings)
        .map(|s| s.id);
    match same {
        Some(id) => Ok(id),
        None => to
            .add_style(&style.name, style.settings.clone())
            .map_err(doc_err),
    }
}

/// An id for the app: a small counter value.
fn small(id: u64) -> u32 {
    u32::try_from(id).unwrap_or(u32::MAX)
}

#[wasm_bindgen]
impl Scene {
    /// The document's styles: `{ active: id | null, styles: [{ id, name,
    /// settings }] }` as JSON, in the order they were added.
    pub fn styles_json(&self) -> String {
        let styles = self.doc.styles();
        json!({
            "active": styles.active(),
            "styles": styles.list().iter().map(|s| json!({
                "id": s.id, "name": s.name, "settings": s.settings,
            })).collect::<Vec<Value>>(),
        })
        .to_string()
    }

    /// Adds a style and returns its id; it is not made active. A name in use
    /// gets a number.
    ///
    /// # Errors
    /// - `BadStyle` — `settings_json` is no JSON object.
    /// - `InvalidStyle` — a blank or overlong name, or settings or a count
    ///   past the limits.
    pub fn add_style(&mut self, name: String, settings_json: String) -> Result<u32, ApiError> {
        self.ensure_not_busy()?;
        let settings = settings_from_json(&settings_json)?;
        let id = self.doc.add_style(&name, settings).map_err(doc_err)?;
        recording::record(recording::RecordedCall::AddStyle {
            name,
            settings_json,
        });
        Ok(small(id))
    }

    /// Changes a style's name, its settings, or both; `undefined` keeps one.
    ///
    /// # Errors
    /// `UnknownStyle`, and those of [`Scene::add_style`].
    pub fn update_style(
        &mut self,
        id: u32,
        name: Option<String>,
        settings_json: Option<String>,
    ) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        let settings = settings_json
            .as_deref()
            .map(settings_from_json)
            .transpose()?;
        self.doc
            .update_style(u64::from(id), name.as_deref(), settings)
            .map_err(doc_err)?;
        recording::record(recording::RecordedCall::UpdateStyle {
            id,
            name,
            settings_json,
        });
        Ok(())
    }

    /// Deletes a style. A document or Scene that showed it returns to Hew's
    /// own look.
    ///
    /// # Errors
    /// `UnknownStyle`.
    pub fn remove_style(&mut self, id: u32) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        self.doc.remove_style(u64::from(id)).map_err(doc_err)?;
        recording::record(recording::RecordedCall::RemoveStyle { id });
        Ok(())
    }

    /// Draws the document in a style, or (`undefined`) in Hew's own look.
    ///
    /// # Errors
    /// `UnknownStyle`.
    pub fn set_active_style(&mut self, id: Option<u32>) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        self.doc
            .set_active_style(id.map(u64::from))
            .map_err(doc_err)?;
        recording::record(recording::RecordedCall::SetActiveStyle { id });
        Ok(())
    }

    /// Stores a PNG or JPEG for styles to use and returns the name to put
    /// under an `"image"` key of their settings. The same picture added again
    /// returns the same name; one no style names is not saved.
    ///
    /// # Errors
    /// `InvalidStyle` — neither PNG nor JPEG, or too large.
    pub fn add_style_image(&mut self, bytes: &[u8]) -> Result<String, ApiError> {
        self.ensure_not_busy()?;
        let name = self.doc.add_style_image(bytes).map_err(doc_err)?;
        recording::record(recording::RecordedCall::AddStyleImage {
            bytes: bytes.to_vec(),
        });
        Ok(name)
    }

    /// The bytes of a style's picture, or `undefined` for a name the
    /// document has none for.
    pub fn style_image_bytes(&self, name: &str) -> Option<Vec<u8>> {
        self.doc.styles().image(name).map(<[u8]>::to_vec)
    }

    /// One style as a Library item: a `.hew` with nothing in it but the
    /// style, its pictures and `meta_json` (as in
    /// [`Scene::extract_material_item`]).
    ///
    /// # Errors
    /// `UnknownStyle`.
    pub fn extract_style_item(
        &self,
        id: u32,
        meta_json: Option<String>,
    ) -> Result<Vec<u8>, ApiError> {
        let mut item = Document::new();
        let own = copy_style(&self.doc, u64::from(id), &mut item)?;
        item.set_active_style(Some(own)).map_err(doc_err)?;
        apply_library_meta(&mut item, meta_json.as_deref())?;
        Ok(item.save())
    }

    /// Takes the style of a Library item (its active one, else its first)
    /// into the document and returns its id; it is not made active. The same
    /// style taken twice is there once. `undefined` when the item has none.
    ///
    /// # Errors
    /// The load errors of the item, and `InvalidStyle`.
    pub fn insert_style_item(&mut self, bytes: &[u8]) -> Result<Option<u32>, ApiError> {
        self.ensure_not_busy()?;
        let item = Document::load(bytes).map_err(|e| api_err(&e, &e))?;
        let styles = item.styles();
        let Some(id) = styles
            .active()
            .or_else(|| styles.list().first().map(|s| s.id))
        else {
            return Ok(None);
        };
        let own = copy_style(&item, id, &mut self.doc)?;
        recording::record(recording::RecordedCall::InsertStyleItem {
            bytes: bytes.to_vec(),
        });
        Ok(Some(small(own)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nnot really a picture";

    fn styles(s: &Scene) -> Value {
        serde_json::from_str(&s.styles_json()).unwrap()
    }

    #[test]
    fn a_style_is_added_changed_shown_and_deleted() {
        let mut s = Scene::new();
        assert_eq!(styles(&s), json!({ "active": null, "styles": [] }));
        let id = s
            .add_style("Blueprint".into(), r#"{"edges":{"width":2}}"#.into())
            .unwrap();
        s.set_active_style(Some(id)).unwrap();
        s.update_style(id, Some("Plan".into()), Some(r#"{"edges":{}}"#.into()))
            .unwrap();
        assert_eq!(
            styles(&s),
            json!({ "active": id, "styles": [{ "id": id, "name": "Plan", "settings": { "edges": {} } }] })
        );
        s.set_active_style(None).unwrap();
        s.remove_style(id).unwrap();
        assert_eq!(styles(&s), json!({ "active": null, "styles": [] }));
        for (e, code) in [
            (s.remove_style(id).unwrap_err(), "UnknownStyle"),
            (
                s.add_style("A".into(), "[]".into()).unwrap_err(),
                "BadStyle",
            ),
            (
                s.add_style(" ".into(), "{}".into()).unwrap_err(),
                "InvalidStyle",
            ),
            (s.add_style_image(b"GIF89a").unwrap_err(), "InvalidStyle"),
        ] {
            assert!(e.0.contains(code), "{code}: {}", e.0);
        }
    }

    #[test]
    fn a_style_travels_through_a_library_item_with_its_picture() {
        let mut s = Scene::new();
        let image = s.add_style_image(PNG).unwrap();
        let settings = json!({ "background": { "picture": { "image": image } } });
        let id = s
            .add_style("Workshop".into(), settings.to_string())
            .unwrap();
        let item = s
            .extract_style_item(id, Some(r#"{"category":"style"}"#.into()))
            .unwrap();

        let mut other = Scene::new();
        let taken = other.insert_style_item(&item).unwrap().unwrap();
        assert_eq!(other.insert_style_item(&item).unwrap(), Some(taken), "once");
        assert_eq!(styles(&other)["active"], Value::Null, "not shown by itself");
        assert_eq!(styles(&other)["styles"][0]["settings"], settings);
        assert_eq!(other.style_image_bytes(&image).as_deref(), Some(PNG));
        assert_eq!(other.style_image_bytes("none.png"), None);

        assert_eq!(other.insert_style_item(&Scene::new().save()).unwrap(), None);
    }
}
