//! A part's own axes across the wasm boundary: the Axes tool inside an open
//! Object or group sets that part's axes instead of the document's drawing
//! axes. The axes are the part frame override `hew.entity.set_frame` writes
//! (`hew.part` / `frame`, docs/agents/HEW_API.md §7.4), so a document saved
//! with them reads the same everywhere; this entry point takes them in world
//! coordinates, as the tool picks them, and stores them in the face frame's
//! coordinates the override is defined in. A child `#[wasm_bindgen] impl
//! Scene` block like `solid_move_api`.

use wasm_bindgen::prelude::*;

use crate::{ApiError, Scene, doc_err, recording};
use api::part_frame::{FRAME_KEY, FRAME_NAMESPACE, PartFrame, face_frame, leaves_frame};
use api::scope::{Scope, leaves_for};
use kernel::math::{Point3, Vec3};
use kernel::{AttrTarget, AttrValue, AxesFrame, EntityRef, NodeId, ObjectId, Transform};

/// The world frame `(origin, x, y)` in the coordinates of `face`'s frame.
fn in_face_frame(face: &api::part_frame::PartFrame, world: &AxesFrame) -> [[f64; 3]; 3] {
    let local = |v: Vec3| [v.dot(face.x), v.dot(face.y), v.dot(face.z)];
    [
        local(world.origin - face.origin),
        local(world.x),
        local(world.y),
    ]
}

impl Scene {
    /// The world-space leaves a part is measured over: its world
    /// placement's, or, for the group an open group session is editing
    /// (empty while its members are edited in place), the members'. The
    /// members sit where the group puts them, and the frame is chosen by
    /// the shape alone, so both read the same frame.
    pub(crate) fn part_leaves(&self, node: NodeId) -> Result<Vec<(ObjectId, Transform)>, ApiError> {
        let open = matches!(node, NodeId::Group(g) if self.doc.group_session_group() == Some(g));
        if !open {
            let occ = self
                .doc
                .occurrence_at(&[], node)
                .ok_or_else(|| ApiError::new("NotPlaced", "no world placement for that part"))?;
            return leaves_for(&self.doc, &occ, Scope::All).map_err(doc_err);
        }
        let mut leaves = Vec::new();
        for m in self.doc.session_direct_members().unwrap_or_default() {
            if let Some(occ) = self.doc.occurrence_at(&[], m) {
                leaves.extend(leaves_for(&self.doc, &occ, Scope::All).map_err(doc_err)?);
            }
        }
        Ok(leaves)
    }

    /// `part_frame_json`'s answer for the group an open group session is
    /// editing, measured over its members ([`Scene::part_leaves`]); `None`
    /// for any other node.
    pub(crate) fn open_group_frame_json(&self, node: NodeId) -> Option<Result<String, ApiError>> {
        let NodeId::Group(g) = node else { return None };
        if self.doc.group_session_group() != Some(g) {
            return None;
        }
        Some(self.part_leaves(node).and_then(|leaves| {
            let f: PartFrame = leaves_frame(&self.doc, node, &leaves).ok_or_else(|| {
                ApiError::new("NoPartFrame", "that node holds no faces to measure")
            })?;
            let v = |p: [f64; 3]| serde_json::json!(p);
            Ok(serde_json::json!({
                "origin": v([f.origin.x, f.origin.y, f.origin.z]),
                "x": v([f.x.x, f.x.y, f.x.z]),
                "y": v([f.y.x, f.y.y, f.y.z]),
                "z": v([f.z.x, f.z.y, f.z.z]),
                "extents": f.extents.to_vec(),
                "source": f.source.name(),
                "mirrored": false,
                "generation": self.doc.history_generation(),
                "epoch": self.doc.document_epoch(),
            })
            .to_string())
        }))
    }

    /// The entity a part's axes are stored on, for an Object or group
    /// handle (`kind` 0 or 1).
    fn part_entity(kind: u8, id: u64) -> Result<(NodeId, EntityRef), ApiError> {
        match crate::node_id(kind, id)? {
            NodeId::Object(o) => Ok((NodeId::Object(o), EntityRef::Object(o))),
            NodeId::Group(g) => Ok((NodeId::Group(g), EntityRef::Group(g))),
            NodeId::Instance(_) => Err(ApiError::new(
                "NotAPart",
                "only objects and groups take part axes; a component's axes are its definition's",
            )),
        }
    }
}

#[wasm_bindgen]
impl Scene {
    /// Gives the world Object or group `(kind, id)` (`kind` 0 or 1) the
    /// axes spanned by origin `(ox,oy,oz)`, red `(xx,xy,xz)` and green
    /// `(yx,yy,yz)`, in world coordinates: the `hew.part` / `frame` override
    /// `hew.query.part_frame` then reports, which turns and moves with the
    /// part. One undo step. Recorded.
    ///
    /// # Errors
    /// - `NotAPart` — an instance, or a bad kind.
    /// - `NotPlaced` — the handle is stale, hidden, or not a world node.
    ///   The group an open session edits is measured over its members.
    /// - `NoPartFrame` — the part holds no faces to measure.
    /// - `NonFinite` / `NonOrthonormal` — the frame is not one.
    /// - `LockedNode` and the attribute writer's other codes.
    #[allow(clippy::too_many_arguments)]
    pub fn set_part_axes(
        &mut self,
        kind: u8,
        id: u64,
        ox: f64,
        oy: f64,
        oz: f64,
        xx: f64,
        xy: f64,
        xz: f64,
        yx: f64,
        yy: f64,
        yz: f64,
    ) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        let (node, entity) = Self::part_entity(kind, id)?;
        let world = AxesFrame::new(
            Point3::new(ox, oy, oz),
            Vec3::new(xx, xy, xz),
            Vec3::new(yx, yy, yz),
        )
        .map_err(|e| crate::api_err(&e, &format!("{e:?}")))?;
        let leaves = self.part_leaves(node)?;
        let face = face_frame(&self.doc, &leaves)
            .ok_or_else(|| ApiError::new("NoPartFrame", "that part holds no faces to measure"))?;
        let [o, x, y] = in_face_frame(&face, &world);
        let list = |c: [f64; 3]| AttrValue::List(c.iter().map(|&n| AttrValue::Float(n)).collect());
        let mut m = std::collections::BTreeMap::new();
        m.insert("origin".to_string(), list(o));
        m.insert("x".to_string(), list(x));
        m.insert("y".to_string(), list(y));
        let change = self
            .doc
            .attr_set(
                AttrTarget::Entity(entity),
                FRAME_NAMESPACE,
                FRAME_KEY,
                AttrValue::Map(m),
            )
            .map_err(doc_err)?;
        self.reconcile(&change);
        recording::record(recording::RecordedCall::SetPartAxes {
            kind,
            id,
            frame: Some([ox, oy, oz, xx, xy, xz, yx, yy, yz]),
        });
        Ok(())
    }

    /// Takes away the axes [`Scene::set_part_axes`] gave the Object or group
    /// `(kind, id)`: the part is measured along its largest face again. One
    /// undo step when it had axes; nothing changes when it had none.
    /// Recorded.
    ///
    /// # Errors
    /// `NotAPart`, and the attribute writer's codes (`LockedNode`, a stale
    /// handle).
    pub fn clear_part_axes(&mut self, kind: u8, id: u64) -> Result<(), ApiError> {
        self.ensure_not_busy()?;
        let (_, entity) = Self::part_entity(kind, id)?;
        let target = AttrTarget::Entity(entity);
        let present = self
            .doc
            .attr_get(&target)
            .map_err(doc_err)?
            .and_then(|d| d.get(FRAME_NAMESPACE))
            .is_some_and(|ns| ns.contains_key(FRAME_KEY));
        if present {
            let change = self
                .doc
                .attr_delete(target, FRAME_NAMESPACE, Some(FRAME_KEY))
                .map_err(doc_err)?;
            self.reconcile(&change);
        }
        recording::record(recording::RecordedCall::SetPartAxes {
            kind,
            id,
            frame: None,
        });
        Ok(())
    }

    /// Whether the Object or group `(kind, id)` carries axes of its own
    /// ([`Scene::set_part_axes`]), for the command that takes them away.
    pub fn has_part_axes(&self, kind: u8, id: u64) -> bool {
        let Ok((_, entity)) = Self::part_entity(kind, id) else {
            return false;
        };
        self.doc
            .attr_get(&AttrTarget::Entity(entity))
            .ok()
            .flatten()
            .and_then(|d| d.get(FRAME_NAMESPACE))
            .is_some_and(|ns| ns.contains_key(FRAME_KEY))
    }
}
