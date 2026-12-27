//! Styles: how a model is drawn (HEW_FILE_FORMAT.md §4.17). A document
//! holds any number of named styles, one of them active or none, and a Scene
//! that captured the display remembers which one was.
//!
//! The kernel stores a style and never interprets it. Its settings are a
//! JSON object the app reads and draws, kept whole: a setting this build
//! does not know survives a load and a save. The one thing read here is the
//! key `"image"`: at any depth its value names a picture, so a save knows
//! which pictures are in use.
//!
//! View state like the camera (`camera.rs`): persisted with the document,
//! never part of undo history, and left out of
//! [`Document::state_hash`](crate::Document::state_hash). In the file it is
//! the `hefty-styles` feature (`carry.rs`), written only by a document that
//! has a style.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use serde_json::{Map, Value, json};

use crate::document::{Document, DocumentError};

/// Most styles a document holds.
pub const MAX_STYLES: usize = 500;
/// Longest name, in characters.
pub const MAX_STYLE_NAME_CHARS: usize = 200;
/// Largest settings object, as compact JSON text.
pub const MAX_STYLE_SETTINGS_BYTES: usize = 256 * 1024;
/// Largest picture of a style.
pub const MAX_STYLE_IMAGE_BYTES: usize = 32 * 1024 * 1024;
/// Deepest nesting of a settings object.
const MAX_SETTINGS_DEPTH: usize = 16;
/// The settings key whose value names a picture.
const IMAGE_KEY: &str = "image";
/// Where the pictures are in the file.
pub(crate) const STYLE_ENTRY_PREFIX: &str = "styles/";

/// One style.
#[derive(Debug, Clone, PartialEq)]
pub struct DocumentStyle {
    /// The style's own id, unique in its document.
    pub id: u64,
    /// A display name; never empty.
    pub name: String,
    /// The settings, a JSON object the kernel does not interpret.
    pub settings: Map<String, Value>,
}

impl DocumentStyle {
    /// The names of the pictures the settings use.
    pub fn images(&self) -> BTreeSet<String> {
        fn walk(v: &Value, out: &mut BTreeSet<String>) {
            match v {
                Value::Object(m) => {
                    for (k, v) in m {
                        match v {
                            Value::String(s) if k == IMAGE_KEY => {
                                out.insert(s.clone());
                            }
                            _ => walk(v, out),
                        }
                    }
                }
                Value::Array(a) => a.iter().for_each(|v| walk(v, out)),
                _ => {}
            }
        }
        let mut out = BTreeSet::new();
        for (k, v) in &self.settings {
            match v {
                Value::String(s) if k == IMAGE_KEY => {
                    out.insert(s.clone());
                }
                _ => walk(v, &mut out),
            }
        }
        out
    }
}

/// A document's styles.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct DocumentStyles {
    list: Vec<DocumentStyle>,
    active: Option<u64>,
    /// Pictures by name. One no style uses any more stays until the
    /// document is closed, and is not saved.
    images: BTreeMap<String, Arc<Vec<u8>>>,
    /// The next id to give out: an id is never used twice while a document
    /// is open, so a Scene cannot come to name another style.
    next_id: u64,
}

impl DocumentStyles {
    /// Every style, in the order they were added.
    pub fn list(&self) -> &[DocumentStyle] {
        &self.list
    }

    /// The id of the style the document is drawn in; `None` is Hew's own
    /// look.
    pub fn active(&self) -> Option<u64> {
        self.active
    }

    /// The style with id `id`.
    pub fn get(&self, id: u64) -> Option<&DocumentStyle> {
        self.list.iter().find(|s| s.id == id)
    }

    /// The bytes of the picture `name`.
    pub fn image(&self, name: &str) -> Option<&[u8]> {
        self.images.get(name).map(|b| b.as_slice())
    }

    /// The pictures in use, by name.
    fn used_images(&self) -> impl Iterator<Item = (&String, &Arc<Vec<u8>>)> {
        let used: BTreeSet<String> = self.list.iter().flat_map(DocumentStyle::images).collect();
        self.images.iter().filter(move |(n, _)| used.contains(*n))
    }
}

/// `png` or `jpg` by a picture's first bytes, or `None`.
fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else {
        None
    }
}

/// The name of a picture: a hash of its bytes and its kind, so the same
/// picture added twice is stored once.
fn image_name(bytes: &[u8]) -> Option<String> {
    let ext = image_extension(bytes)?;
    // FNV-1a, twice with different offsets: 128 bits keep two pictures of
    // one document apart.
    let hash = |mut h: u64| {
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
        h
    };
    Some(format!(
        "{:016x}{:016x}.{ext}",
        hash(0xcbf2_9ce4_8422_2325),
        hash(0x6c62_272e_07bb_0142)
    ))
}

fn depth_ok(v: &Value, left: usize) -> bool {
    match v {
        Value::Object(m) => left > 0 && m.values().all(|v| depth_ok(v, left - 1)),
        Value::Array(a) => left > 0 && a.iter().all(|v| depth_ok(v, left - 1)),
        _ => true,
    }
}

/// Why a name cannot be a style's, or `None` for a usable one.
fn name_fault(name: &str) -> Option<&'static str> {
    if name.trim().is_empty() {
        Some("the name is empty")
    } else if name.chars().count() > MAX_STYLE_NAME_CHARS {
        Some("the name is too long")
    } else {
        None
    }
}

/// Why settings cannot be stored, or `None` for usable ones.
fn settings_fault(settings: &Map<String, Value>) -> Option<&'static str> {
    if !settings.values().all(|v| depth_ok(v, MAX_SETTINGS_DEPTH)) {
        return Some("the settings are nested too deeply");
    }
    let size = serde_json::to_string(settings).map_or(usize::MAX, |t| t.len());
    (size > MAX_STYLE_SETTINGS_BYTES).then_some("the settings are too large")
}

fn invalid(what: &'static str) -> DocumentError {
    DocumentError::InvalidStyle { what }
}

impl Document {
    /// The document's styles.
    pub fn styles(&self) -> &DocumentStyles {
        &self.styles
    }

    /// Adds a style and returns its id. It is not made active. A name in
    /// use gets a number, as "Blueprint 2". Not undoable, like every call
    /// here.
    ///
    /// # Errors
    /// [`DocumentError::InvalidStyle`] for an empty or overlong name,
    /// settings past the limits of this module, or a document that holds
    /// [`MAX_STYLES`] already. The document is untouched.
    pub fn add_style(
        &mut self,
        name: &str,
        settings: Map<String, Value>,
    ) -> Result<u64, DocumentError> {
        if self.styles.list.len() >= MAX_STYLES {
            return Err(invalid("the document holds too many styles"));
        }
        if let Some(what) = name_fault(name).or_else(|| settings_fault(&settings)) {
            return Err(invalid(what));
        }
        let name = self.free_style_name(name.trim(), None);
        let floor = self.styles.list.iter().map(|s| s.id).max().unwrap_or(0);
        let id = self.styles.next_id.max(floor + 1);
        self.styles.next_id = id + 1;
        self.styles.list.push(DocumentStyle { id, name, settings });
        Ok(id)
    }

    /// Changes a style's name, its settings, or both; `None` keeps one.
    ///
    /// # Errors
    /// [`DocumentError::UnknownStyle`] for an id no style has, and
    /// [`DocumentError::InvalidStyle`] as in [`Document::add_style`]. The
    /// document is untouched.
    pub fn update_style(
        &mut self,
        id: u64,
        name: Option<&str>,
        settings: Option<Map<String, Value>>,
    ) -> Result<(), DocumentError> {
        let index = self.style_index(id)?;
        let fault = name
            .and_then(name_fault)
            .or_else(|| settings.as_ref().and_then(settings_fault));
        if let Some(what) = fault {
            return Err(invalid(what));
        }
        if let Some(name) = name {
            self.styles.list[index].name = self.free_style_name(name.trim(), Some(id));
        }
        if let Some(settings) = settings {
            self.styles.list[index].settings = settings;
        }
        Ok(())
    }

    /// Deletes a style. If it was active, the document returns to Hew's own
    /// look; a Scene that remembered it shows that look too.
    ///
    /// # Errors
    /// [`DocumentError::UnknownStyle`] for an id no style has.
    pub fn remove_style(&mut self, id: u64) -> Result<(), DocumentError> {
        let index = self.style_index(id)?;
        self.styles.list.remove(index);
        if self.styles.active == Some(id) {
            self.styles.active = None;
        }
        for scene in &mut self.scenes {
            if scene.style == Some(Some(id)) {
                scene.style = Some(None);
            }
        }
        Ok(())
    }

    /// Draws the document in the style `id`, or (`None`) in Hew's own look.
    ///
    /// # Errors
    /// [`DocumentError::UnknownStyle`] for an id no style has.
    pub fn set_active_style(&mut self, id: Option<u64>) -> Result<(), DocumentError> {
        if let Some(id) = id {
            self.style_index(id)?;
        }
        self.styles.active = id;
        Ok(())
    }

    /// Stores a PNG or JPEG for styles to use and returns the name to put
    /// under an `"image"` key of their settings. The same picture added
    /// again returns the same name. One no style uses is not saved.
    ///
    /// # Errors
    /// [`DocumentError::InvalidStyle`] for bytes that are neither, or more
    /// than [`MAX_STYLE_IMAGE_BYTES`].
    pub fn add_style_image(&mut self, bytes: &[u8]) -> Result<String, DocumentError> {
        if bytes.len() > MAX_STYLE_IMAGE_BYTES {
            return Err(invalid("the picture is too large"));
        }
        let name = image_name(bytes).ok_or_else(|| invalid("the picture is no PNG or JPEG"))?;
        self.styles
            .images
            .entry(name.clone())
            .or_insert_with(|| Arc::new(bytes.to_vec()));
        Ok(name)
    }

    fn style_index(&self, id: u64) -> Result<usize, DocumentError> {
        self.styles
            .list
            .iter()
            .position(|s| s.id == id)
            .ok_or(DocumentError::UnknownStyle)
    }

    /// `name`, or `name N` with the lowest N ≥ 2 that no style but `own`
    /// is using.
    fn free_style_name(&self, name: &str, own: Option<u64>) -> String {
        let taken = |n: &str| {
            self.styles
                .list
                .iter()
                .any(|s| Some(s.id) != own && s.name == n)
        };
        if !taken(name) {
            return name.to_string();
        }
        (2usize..)
            .map(|n| format!("{name} {n}"))
            .find(|n| !taken(n))
            .expect("some number is free")
    }

    /// What a save writes of the styles, or `None` for a document without
    /// one.
    pub(crate) fn styles_feature(&self) -> Option<StylesFeature> {
        if self.styles.list.is_empty() {
            return None;
        }
        Some(StylesFeature {
            styles: self.styles.list.clone(),
            active: self.styles.active,
            scenes: self
                .scenes
                .iter()
                .filter_map(|s| s.style.map(|style| (s.sid, style)))
                .collect(),
            images: self
                .styles
                .used_images()
                .map(|(n, b)| (n.clone(), b.clone()))
                .collect(),
        })
    }

    /// Puts what a file held into place. In a file without a style, a Scene
    /// that captured the display shows Hew's own look. In one with styles, a
    /// Scene it has no row for (an older release added it) leaves the style
    /// alone when it is applied. Run once, at the end of a load.
    pub(crate) fn settle_styles(&mut self, feature: Option<StylesFeature>) {
        let Some(feature) = feature else {
            for scene in &mut self.scenes {
                scene.style = scene.display.is_some().then_some(None);
            }
            return;
        };
        self.styles = DocumentStyles {
            next_id: feature.styles.iter().map(|s| s.id).max().unwrap_or(0) + 1,
            active: feature.active,
            images: feature.images.into_iter().collect(),
            list: feature.styles,
        };
        for scene in &mut self.scenes {
            scene.style = feature
                .scenes
                .iter()
                .find(|(sid, _)| *sid == scene.sid)
                .map(|(_, style)| *style);
        }
    }
}

/// The data of the `hefty-styles` feature: the text of the top-level
/// `styles` key, and the pictures, each an entry `styles/<name>`.
#[derive(Debug, Clone, PartialEq, Default)]
pub(crate) struct StylesFeature {
    pub styles: Vec<DocumentStyle>,
    pub active: Option<u64>,
    /// By Scene sid, the style the Scene shows.
    pub scenes: Vec<(u64, Option<u64>)>,
    pub images: Vec<(String, Arc<Vec<u8>>)>,
}

impl StylesFeature {
    /// The compact JSON text of the key:
    /// `{"active":id|null,"scenes":[{"sid","style":id|null}],
    /// "styles":[{"id","name","settings"}]}`.
    pub(crate) fn to_text(&self) -> String {
        let styles: Vec<Value> = self
            .styles
            .iter()
            .map(|s| json!({ "id": s.id, "name": s.name, "settings": s.settings }))
            .collect();
        let scenes: Vec<Value> = self
            .scenes
            .iter()
            .map(|(sid, style)| json!({ "sid": sid, "style": style }))
            .collect();
        json!({ "active": self.active, "scenes": scenes, "styles": styles }).to_string()
    }

    /// Reads [`Self::to_text`]'s form, without the pictures. `None` for
    /// anything else: a repeated or zero id, a name or settings
    /// [`Document::add_style`] refuses, a Scene listed twice, or a style
    /// named that is not in the list.
    pub(crate) fn parse(raw: &str) -> Option<StylesFeature> {
        let v: Value = serde_json::from_str(raw).ok()?;
        let mut ids = BTreeSet::new();
        let mut styles = Vec::new();
        for s in v.get("styles")?.as_array()? {
            let id = s.get("id")?.as_u64()?;
            let name = s.get("name")?.as_str()?;
            let settings = s.get("settings")?.as_object()?;
            if id == 0
                || !ids.insert(id)
                || name_fault(name).is_some()
                || settings_fault(settings).is_some()
            {
                return None;
            }
            styles.push(DocumentStyle {
                id,
                name: name.to_string(),
                settings: settings.clone(),
            });
        }
        if styles.is_empty() || styles.len() > MAX_STYLES {
            return None;
        }
        let known = |v: &Value| -> Option<Option<u64>> {
            match v {
                Value::Null => Some(None),
                v => v.as_u64().filter(|id| ids.contains(id)).map(Some),
            }
        };
        let active = known(v.get("active")?)?;
        let mut scenes: Vec<(u64, Option<u64>)> = Vec::new();
        for s in v.get("scenes")?.as_array()? {
            let sid = s.get("sid")?.as_u64()?;
            if scenes.iter().any(|(o, _)| *o == sid) {
                return None;
            }
            scenes.push((sid, known(s.get("style")?)?));
        }
        Some(StylesFeature {
            styles,
            active,
            scenes,
            images: Vec::new(),
        })
    }

    /// The picture a zip entry holds: its name, when the entry is
    /// `styles/<name>` with the name [`Document::add_style_image`] gives
    /// these bytes. `None` for anything else.
    pub(crate) fn image_of_entry(path: &str, bytes: &[u8]) -> Option<String> {
        let name = path.strip_prefix(STYLE_ENTRY_PREFIX)?;
        (bytes.len() <= MAX_STYLE_IMAGE_BYTES && image_name(bytes).as_deref() == Some(name))
            .then(|| name.to_string())
    }
}
