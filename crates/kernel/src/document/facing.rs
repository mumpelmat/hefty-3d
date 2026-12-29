//! Components that always face the camera (HEW_FILE_FORMAT.md §4.4,
//! `faces_camera`): the flag on a definition, and where its placements
//! stand for a given view.
//!
//! Such a component keeps its saved pose. A view turns it about its own
//! vertical axis, so that its front (its −Y side) looks at the viewer; it is
//! never tipped. The axis runs through its origin, or through the middle of
//! its footprint when the origin lies away from it. Drawing and snapping ask for
//! the turned placements ([`Document::facing_placements`]); every other
//! reader keeps the saved pose. Nothing here changes a document, so looking
//! around is no undo step and leaves nothing unsaved.

use crate::ids::{ComponentId, InstanceId, ObjectId, SketchId};
use crate::math::{Point3, Vec3};
use crate::tol;
use crate::transform::Transform;

use super::{DocAction, DocChange, Document, DocumentError};

/// What a view looks at the model from, in world coordinates.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FacingView {
    /// Where the viewer stands. Unused by a parallel projection.
    pub eye: Point3,
    /// The direction the view looks in, away from the viewer.
    pub dir: Vec3,
    /// The direction that is up on the screen.
    pub up: Vec3,
    /// Parallel projection: every component turns by the same rule,
    /// wherever it stands.
    pub parallel: bool,
}

/// Below this share of its length a direction counts as running along the
/// axis: the view looks straight down on the component.
const ALONG_AXIS: f64 = 1e-6;

/// The part of `v` perpendicular to the unit vector `axis`, normalized, or
/// `None` when `v` runs along it.
fn across(v: Vec3, axis: Vec3) -> Option<Vec3> {
    let v = v.normalized().ok()?;
    let flat = v - axis * v.dot(axis);
    (flat.length() > ALONG_AXIS)
        .then(|| flat.normalized().ok())
        .flatten()
}

impl FacingView {
    /// `pose` turned about its own vertical axis through `about`, a point in
    /// its own coordinates, until its front looks at the viewer. A pose
    /// without a usable axis or front, and one already facing, comes back as
    /// it is.
    pub fn turned(&self, pose: &Transform, about: Point3) -> Transform {
        self.try_turned(pose, about).unwrap_or(*pose)
    }

    fn try_turned(&self, pose: &Transform, about: Point3) -> Option<Transform> {
        let pivot = pose.apply_point(about);
        let axis = pose
            .apply_vector(Vec3::new(0.0, 0.0, 1.0))
            .normalized()
            .ok()?;
        let front = across(pose.apply_vector(Vec3::new(0.0, -1.0, 0.0)), axis)?;
        let toward = if self.parallel {
            self.dir * -1.0
        } else {
            self.eye - pivot
        };
        // Seen along its axis there is no side to turn to; the front then
        // looks at the bottom of the screen, where it would be if the view
        // tipped toward the horizon. From below that is the top.
        let target = across(toward, axis).or_else(|| {
            let sign = if self.dir.dot(axis) > 0.0 { 1.0 } else { -1.0 };
            across(self.up * sign, axis)
        })?;
        let angle = crate::trig::atan2(front.cross(target).dot(axis), front.dot(target));
        if angle == 0.0 {
            return None;
        }
        let from = Vec3::new(pivot.x, pivot.y, pivot.z);
        let turn = Transform::rotation(axis, angle).ok()?;
        Some(
            pose.then(&Transform::translation(from * -1.0))
                .then(&turn)
                .then(&Transform::translation(from)),
        )
    }
}

impl Document {
    /// Whether the live definition `component` always faces the camera.
    pub fn component_faces_camera(&self, component: ComponentId) -> bool {
        self.components
            .get(component)
            .is_some_and(|c| !c.hidden && c.faces_camera)
    }

    /// Makes a component always face the camera, or stop doing so, for
    /// every copy of it, recording an undoable
    /// [`DocAction::ComponentFacing`]. Setting what already holds is a
    /// no-op without an undo entry.
    ///
    /// # Errors
    /// - [`DocumentError::UnknownComponent`]: stale or hidden component.
    /// - as [`Document::set_component_name`] for a locked one.
    pub fn set_component_faces_camera(
        &mut self,
        component: ComponentId,
        faces: bool,
    ) -> Result<DocChange, DocumentError> {
        let before = match self.components.get(component) {
            Some(c) if !c.hidden => c.faces_camera,
            _ => return Err(DocumentError::UnknownComponent),
        };
        self.refuse_def_frozen(component)?;
        if before == faces {
            return Ok(self.component_change(component));
        }
        self.components[component].faces_camera = faces;
        self.undo
            .push(DocAction::ComponentFacing { component, faces });
        self.commit_new_action();
        self.debug_validate();
        Ok(self.component_change(component))
    }

    /// Whether anything `instance` places faces the camera: its own
    /// definition, or one nested in it. A definition open for editing
    /// stands still and does not count.
    pub fn instance_faces_camera(&self, instance: InstanceId) -> bool {
        self.instance_def(instance)
            .is_some_and(|def| self.def_tree_turns(def))
    }

    /// The world instances a view turns ([`Document::instance_faces_camera`]),
    /// in stable order. Costs next to nothing in a document without a
    /// component that faces the camera.
    pub fn instances_facing_camera(&self) -> Vec<InstanceId> {
        if !self
            .components
            .values()
            .any(|c| c.faces_camera && !c.hidden)
        {
            return Vec::new();
        }
        let mut memo = std::collections::BTreeMap::new();
        self.instance_ids()
            .into_iter()
            .filter(|&i| {
                self.instance_def(i)
                    .is_some_and(|def| *memo.entry(def).or_insert_with(|| self.def_tree_turns(def)))
            })
            .collect()
    }

    /// Whether `def`, or a definition nested in it, turns to the view.
    fn def_tree_turns(&self, def: ComponentId) -> bool {
        let mut seen = std::collections::BTreeSet::from([def]);
        let mut stack = vec![def];
        while let Some(d) = stack.pop() {
            if self.def_turns(d) {
                return true;
            }
            for next in self.def_member_instance_defs(d) {
                if seen.insert(next) {
                    stack.push(next);
                }
            }
        }
        false
    }

    /// Whether placements of `def` are turned to the view now: it faces the
    /// camera and is not open for editing.
    pub(super) fn def_turns(&self, def: ComponentId) -> bool {
        self.component_faces_camera(def) && self.frame_on_loan(def).is_none()
    }

    /// The point, in its own coordinates, that a component facing the camera
    /// turns about: its origin, or the middle of its footprint when the
    /// origin lies more than half the footprint's longer side away from it.
    /// A component made in the model has the model's origin for its own,
    /// however far away it was drawn, and must turn where it stands.
    pub fn facing_pivot(&self, def: ComponentId) -> Point3 {
        let mut lo = (f64::INFINITY, f64::INFINITY);
        let mut hi = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        // Whether the footprint so far reaches the origin. More points only
        // widen it, so the first yes is final, and it comes early for a
        // component with its origin where it stands.
        let mut reaches = |p: Point3| {
            lo = (lo.0.min(p.x), lo.1.min(p.y));
            hi = (hi.0.max(p.x), hi.1.max(p.y));
            let near = (hi.0 - lo.0).max(hi.1 - lo.1) / 2.0 + tol::MAKING;
            lo.0 <= near && lo.1 <= near && hi.0 >= -near && hi.1 >= -near
        };
        for (o, at) in self.expanded_def_placements(def) {
            let Some(obj) = self.object(o) else { continue };
            if obj
                .vertices()
                .values()
                .any(|v| reaches(at.apply_point(v.position)))
            {
                return Point3::ORIGIN;
            }
        }
        for (s, at) in self.expanded_def_sketch_placements(def) {
            let Some(sketch) = self.sketch(s) else {
                continue;
            };
            if sketch
                .vertices()
                .values()
                .any(|v| reaches(at.apply_point(v.position)))
            {
                return Point3::ORIGIN;
            }
        }
        if lo.0 > hi.0 {
            return Point3::ORIGIN;
        }
        Point3::new((lo.0 + hi.0) / 2.0, (lo.1 + hi.1) / 2.0, 0.0)
    }

    /// The pose `instance` itself is shown at in `view`: turned when its own
    /// definition faces the camera, else its saved pose. `None` for a stale
    /// or hidden instance.
    pub fn instance_view_pose(&self, instance: InstanceId, view: &FacingView) -> Option<Transform> {
        let (def, pose) = (self.instance_def(instance)?, self.instance_pose(instance)?);
        Some(if self.def_turns(def) {
            view.turned(&pose, self.facing_pivot(def))
        } else {
            pose
        })
    }

    /// [`Document::expanded_def_placements`] of `instance` in WORLD
    /// coordinates as `view` shows them, entry for entry: each component
    /// that faces the camera is turned to it, with everything inside it.
    /// Empty for a stale or hidden instance.
    pub fn facing_placements(
        &self,
        instance: InstanceId,
        view: &FacingView,
    ) -> Vec<(ObjectId, Transform)> {
        let mut out = Vec::new();
        if let (Some(def), Some(pose)) = (self.instance_def(instance), self.instance_pose(instance))
        {
            self.expand_def_core_with(def, &pose, &mut out, None, None, Some(view));
        }
        out
    }

    /// [`Document::expanded_def_sketch_placements`] of `instance` in WORLD
    /// coordinates as `view` shows them, by the rule of
    /// [`Document::facing_placements`]. Empty for a stale or hidden instance.
    pub fn facing_sketch_placements(
        &self,
        instance: InstanceId,
        view: &FacingView,
    ) -> Vec<(SketchId, Transform)> {
        match (self.instance_def(instance), self.instance_pose(instance)) {
            (Some(def), Some(pose)) => self.expand_def_sketches_with(def, &pose, Some(view)),
            _ => Vec::new(),
        }
    }

    /// Settles the flags a file recorded, by the stable id of each
    /// component.
    pub(super) fn settle_faces_camera(&mut self, read: Vec<(u64, bool)>) {
        let on: std::collections::BTreeSet<u64> =
            read.into_iter().filter(|r| r.1).map(|r| r.0).collect();
        if on.is_empty() {
            return;
        }
        let ids: Vec<ComponentId> = self
            .sids()
            .filter_map(|(e, s)| match e {
                super::EntityRef::Component(c) if on.contains(&s) => Some(*c),
                _ => None,
            })
            .collect();
        for id in ids {
            if let Some(c) = self.components.get_mut(id) {
                c.faces_camera = true;
            }
        }
    }
}
