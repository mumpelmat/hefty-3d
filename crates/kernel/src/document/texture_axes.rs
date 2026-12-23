//! A document's side of [`TextureAxes`]: which Objects show a texture
//! through them, what a paint does to them, and how they reach and leave a
//! file.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};

use crate::ids::{ComponentId, FaceId, InstanceId, MaterialId, ObjectId};
use crate::material::{FaceMaterial, UvFrame};
use crate::texture_axes::TextureAxes;
use crate::topo::Object;
use crate::transform::Transform;

use super::{DocAction, Document, ObjectOwner, SessionFrame};

/// The definitions some placement passes a textured material down to:
/// `placements` is each placement's definition, the definition that owns it
/// (`None` for a world placement) and its own material.
pub(crate) fn textured_definitions(
    placements: &[(ComponentId, Option<ComponentId>, FaceMaterial)],
    textured: &BTreeSet<MaterialId>,
) -> BTreeSet<ComponentId> {
    let mut out: BTreeSet<ComponentId> = placements
        .iter()
        .filter(|(_, _, m)| m.is_some_and(|m| textured.contains(&m)))
        .map(|&(def, ..)| def)
        .collect();
    // A placement without a material passes on what its owner was given.
    loop {
        let before = out.len();
        for &(def, owner, m) in placements {
            if m.is_none() && owner.is_some_and(|o| out.contains(&o)) {
                out.insert(def);
            }
        }
        if out.len() == before {
            return out;
        }
    }
}

/// Whether `obj` shows a texture through its texture axes: a face without a
/// frame of its own whose front or back resolves to a material of
/// `textured`, or to one a placement passes down (`inherits`).
pub(crate) fn shows_axes(obj: &Object, textured: &BTreeSet<MaterialId>, inherits: bool) -> bool {
    if textured.is_empty() {
        return false;
    }
    let base = match obj.default_material {
        Some(m) => textured.contains(&m),
        None => inherits,
    };
    obj.faces.values().any(|f| {
        f.uv_frame.is_none()
            && (f.material.map_or(base, |m| textured.contains(&m))
                || f.back_material.is_some_and(|m| textured.contains(&m)))
    })
}

/// The textures an Object shows through its axes, face by face: the front's
/// own or base material, the back's, and whether a placement's shows.
type Look = BTreeSet<(FaceId, bool, FaceMaterial)>;

/// What the Objects a paint may change looked like before it
/// ([`Document::texture_looks`]).
pub(super) struct TextureLooks(BTreeMap<ObjectId, Look>);

impl Document {
    fn textured_materials(&self) -> BTreeSet<MaterialId> {
        self.materials
            .iter()
            .filter(|(_, m)| m.texture.is_some())
            .map(|(id, _)| id)
            .collect()
    }

    /// The definitions given a textured material by a placement. A
    /// placement an open session hid counts.
    fn definitions_given_texture(&self, textured: &BTreeSet<MaterialId>) -> BTreeSet<ComponentId> {
        let session_hid: BTreeSet<_> = self
            .sessions
            .iter()
            .filter_map(|f| match f {
                SessionFrame::Component(s) => Some(s.hidden_instances.iter().copied()),
                SessionFrame::Group(_) => None,
            })
            .flatten()
            .collect();
        let placements: Vec<_> = self
            .instances
            .iter()
            .filter(|(i, r)| !r.hidden || session_hid.contains(i))
            .map(|(_, r)| (r.def, r.owner_def, r.material))
            .collect();
        textured_definitions(&placements, textured)
    }

    /// The definition `object` belongs to, also while a session has its
    /// members on loan to the world.
    fn definition_of_object(&self, object: ObjectId) -> Option<ComponentId> {
        if let ObjectOwner::Definition { def, .. } = self.objects.get(object)?.owner {
            return Some(def);
        }
        self.sessions.iter().find_map(|f| match f {
            SessionFrame::Component(s) if s.members.contains(&object) => Some(s.component),
            _ => None,
        })
    }

    fn texture_look(
        &self,
        object: ObjectId,
        textured: &BTreeSet<MaterialId>,
        given: &BTreeSet<ComponentId>,
    ) -> Look {
        let obj = &self.objects[object].object;
        let inherits = self
            .definition_of_object(object)
            .is_some_and(|d| given.contains(&d));
        let mut look = Look::new();
        for (id, f) in obj.faces.iter().filter(|(_, f)| f.uv_frame.is_none()) {
            match f.material.or(obj.default_material) {
                Some(m) if textured.contains(&m) => {
                    look.insert((id, false, Some(m)));
                }
                None if inherits => {
                    look.insert((id, false, None));
                }
                _ => {}
            }
            if let Some(m) = f.back_material.filter(|m| textured.contains(m)) {
                look.insert((id, true, Some(m)));
            }
        }
        look
    }

    /// The looks of those of `objects` whose axes a paint could renew:
    /// taken before the paint, handed to [`Self::renew_texture_axes`] after
    /// it. An Object on the model's own axes needs no renewing and is left
    /// out, so this costs nothing in the common case.
    pub(super) fn texture_looks(
        &self,
        objects: impl IntoIterator<Item = ObjectId>,
    ) -> TextureLooks {
        let moved: Vec<ObjectId> = objects
            .into_iter()
            .filter(|&o| {
                self.objects
                    .get(o)
                    .is_some_and(|r| r.object.texture_axes != TextureAxes::default())
            })
            .collect();
        if moved.is_empty() {
            return TextureLooks(BTreeMap::new());
        }
        let textured = self.textured_materials();
        let given = self.definitions_given_texture(&textured);
        TextureLooks(
            moved
                .into_iter()
                .map(|o| (o, self.texture_look(o, &textured, &given)))
                .collect(),
        )
    }

    /// Starts the axes afresh, in the model's own, on every Object of
    /// `before` that the paint just made gave a texture it has no history
    /// with: one that showed no texture, or one on the old rule that keeps
    /// none of the textures it showed. Returns the undo records.
    pub(super) fn renew_texture_axes(&mut self, before: TextureLooks) -> Vec<DocAction> {
        if before.0.is_empty() {
            return Vec::new();
        }
        let textured = self.textured_materials();
        let given = self.definitions_given_texture(&textured);
        let mut out = Vec::new();
        for (object, was) in before.0 {
            let now = self.texture_look(object, &textured, &given);
            let prev = self.objects[object].object.texture_axes;
            let fresh =
                !now.is_empty() && (was.is_empty() || (prev.is_legacy() && now.is_disjoint(&was)));
            if fresh {
                let next = TextureAxes::default();
                self.objects[object].object.texture_axes = next;
                out.push(DocAction::SetTextureAxes { object, prev, next });
            }
        }
        out
    }

    /// Gives every Object of a document just loaded its texture axes: what
    /// the file holds (`read`, by stable id), else the old rule where the
    /// Object shows a texture through them, so an older file looks as it
    /// did, else the model's own.
    pub(super) fn settle_texture_axes(&mut self, read: Vec<(u64, TextureAxes)>) {
        let index = crate::carry::SidObjects::of(self);
        let read: BTreeMap<ObjectId, TextureAxes> = read
            .into_iter()
            .filter_map(|(sid, a)| Some((index.id(sid)?, a)))
            .collect();
        let textured = self.textured_materials();
        let given = self.definitions_given_texture(&textured);
        for (id, rec) in self.objects.iter_mut() {
            let inherits = match rec.owner {
                ObjectOwner::Definition { def, .. } => given.contains(&def),
                ObjectOwner::World { .. } => false,
            };
            rec.object.texture_axes = match read.get(&id) {
                Some(&a) => a,
                None if shows_axes(&rec.object, &textured, inherits) => TextureAxes::legacy(),
                None => TextureAxes::default(),
            };
        }
    }

    /// `b` as an operand of a combine whose result takes `a`'s texture
    /// axes: each painted face whose picture would turn round under them
    /// gets a frame that holds it where it is. A face the axes only shift
    /// is left alone, so its pattern joins `a`'s and flush faces still
    /// merge.
    pub(super) fn keeping_textures<'a>(
        &self,
        a: &Object,
        b: &'a Object,
        b_to_a: &Transform,
    ) -> Cow<'a, Object> {
        let theirs = b.texture_axes.moved(b_to_a);
        if theirs == a.texture_axes {
            return Cow::Borrowed(b);
        }
        let mut frames: Vec<(FaceId, UvFrame)> = Vec::new();
        for (id, f) in b.faces.iter().filter(|(_, f)| f.uv_frame.is_none()) {
            let Some(size) = f
                .material
                .and_then(|m| self.materials.get(m))
                .and_then(|m| m.texture.as_ref())
                .map(|t| t.world_size)
            else {
                continue;
            };
            let n = f.plane.normal();
            let Ok(placed) = b_to_a.apply_normal(n).normalized() else {
                continue;
            };
            let kept = theirs
                .projection(placed)
                .same_directions(&a.texture_axes.projection(placed));
            let frame = b.texture_axes.projection(n).frame(size);
            if !kept && frame.is_valid() {
                frames.push((id, frame));
            }
        }
        if frames.is_empty() {
            return Cow::Borrowed(b);
        }
        let mut out = b.clone();
        for (id, frame) in frames {
            out.faces[id].uv_frame = Some(frame);
        }
        Cow::Owned(out)
    }

    /// [`Self::keeping_textures`] for several operands in one frame, whose
    /// result takes the first one's axes.
    pub(super) fn keeping_textures_of_first<'a>(
        &self,
        operands: &[&'a Object],
    ) -> Vec<Cow<'a, Object>> {
        operands
            .iter()
            .map(|&o| self.keeping_textures(operands[0], o, &Transform::IDENTITY))
            .collect()
    }

    /// The Objects a material on `instance` can show on: the members of its
    /// definition, and of every definition placed inside that one.
    pub(super) fn objects_given_material_by(&self, instance: InstanceId) -> Vec<ObjectId> {
        let mut defs: BTreeSet<ComponentId> = BTreeSet::new();
        let mut stack: Vec<ComponentId> = self
            .instances
            .get(instance)
            .map(|r| r.def)
            .into_iter()
            .collect();
        while let Some(def) = stack.pop() {
            if defs.insert(def) {
                stack.extend(
                    self.instances
                        .values()
                        .filter(|r| r.owner_def == Some(def))
                        .map(|r| r.def),
                );
            }
        }
        self.objects
            .keys()
            .filter(|&o| {
                self.definition_of_object(o)
                    .is_some_and(|d| defs.contains(&d))
            })
            .collect()
    }

    /// The frame that draws a texture of `world_size` meters on `face` just
    /// as the face shows it without a frame of its own: where the Position
    /// Texture tool starts. `None` if `object` or `face` is unknown, or
    /// `world_size` is not positive.
    pub fn face_default_uv_frame(
        &self,
        object: ObjectId,
        face: FaceId,
        world_size: [f64; 2],
    ) -> Option<UvFrame> {
        if !world_size.iter().all(|w| w.is_finite() && *w > 0.0) {
            return None;
        }
        let rec = self.objects.get(object).filter(|r| !r.hidden)?;
        let n = rec.object.faces().get(face)?.plane.normal();
        Some(rec.object.texture_axes.projection(n).frame(world_size))
    }
}
