//! Section planes as things in the model (docs/dev/design/section-planes.md):
//! any number of named planes, each with its own id, any number of them
//! active (cutting) at once: each active plane removes the side its normal
//! points at. Placing, moving, renaming, activating and
//! deleting a plane are undo steps. Scenes remember which plane they turn
//! on.
//!
//! Ids: a plane's id comes from its own counter, not from the shared stable
//! id counter, so that a file read with planes derived from its baseline
//! keys mints the same entity sids as before.
//!
//! The file keeps the baseline keys an older Hew reads (`section_plane`,
//! `scenes[].section`, HEW_FILE_FORMAT.md §4.13) and adds the
//! `hefty-section-planes` feature only when the planes say more than those
//! keys do. [`Document::section_plane`] is the baseline view of the planes:
//! the active plane, else the first one, inactive.

use std::collections::BTreeSet;

use crate::document::{Document, DocumentError};
use crate::math::{Plane, Point3, Vec3};
use crate::scenes::{SectionPlaneState, sections_match, validate_section_plane};
use crate::transform::Transform;

/// One section plane. `normal` is unit length and points at the side the
/// cut removes, as [`SectionPlaneState`]'s does.
#[derive(Debug, Clone, PartialEq)]
pub struct SectionPlane {
    /// The plane's own id, unique in its document.
    pub id: u64,
    /// A display name; never empty.
    pub name: String,
    pub origin: Point3,
    pub normal: Vec3,
    /// Whether the plane cuts. Any number of planes may cut at once.
    pub active: bool,
}

impl SectionPlane {
    /// The plane's position and state as the baseline keys hold it.
    pub fn state(&self) -> SectionPlaneState {
        SectionPlaneState {
            origin: self.origin,
            normal: self.normal,
            active: self.active,
        }
    }
}

/// What a section plane edit did, for its undo label.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SectionPlaneEdit {
    Add,
    Move,
    Rename,
    Activate,
    Deactivate,
    Delete,
}

/// The fields [`Document::update_section_plane`] changes; `None` keeps one.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SectionPlanePatch {
    pub name: Option<String>,
    pub origin: Option<Point3>,
    pub normal: Option<Vec3>,
}

/// The baseline view of a plane list: the first active plane, else the
/// first one, inactive. `None` without planes.
pub(crate) fn baseline_plane(planes: &[SectionPlane]) -> Option<SectionPlaneState> {
    planes
        .iter()
        .find(|p| p.active)
        .or_else(|| planes.first())
        .map(SectionPlane::state)
}

/// What a Scene that turns on `set` holds in its baseline `section` key:
/// the first plane it turns on, else the baseline plane turned off, else no
/// plane.
pub(crate) fn baseline_scene_section(
    planes: &[SectionPlane],
    set: &BTreeSet<u64>,
) -> Option<SectionPlaneState> {
    if let Some(p) = planes.iter().find(|p| set.contains(&p.id)) {
        return Some(SectionPlaneState {
            active: true,
            ..p.state()
        });
    }
    baseline_plane(planes).map(|s| SectionPlaneState { active: false, ..s })
}

/// The lowest "Section Plane N" (N ≥ 1) no plane of `planes` is using.
pub(crate) fn next_plane_name(planes: &[SectionPlane]) -> String {
    let mut n = 1usize;
    loop {
        let candidate = format!("Section Plane {n}");
        if !planes.iter().any(|p| p.name == candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Reads planes from the baseline keys of a file that has no
/// `hefty-section-planes` (or whose planes an older Hew changed): the
/// document's plane becomes plane 1, and each Scene's captured cut is
/// matched to a plane, or becomes an inactive plane of its own when it is
/// active and matches none. A Scene that captured no cut, or an inactive
/// one, turns on no plane. Returns the planes and, per Scene in order, the
/// set it turns on (`None` when the Scene captures no section).
pub(crate) fn derive_from_baseline(
    doc_plane: Option<SectionPlaneState>,
    scene_sections: &[Option<Option<SectionPlaneState>>],
) -> (Vec<SectionPlane>, Vec<Option<BTreeSet<u64>>>) {
    let mut planes: Vec<SectionPlane> = Vec::new();
    if let Some(p) = doc_plane {
        planes.push(SectionPlane {
            id: 1,
            name: next_plane_name(&planes),
            origin: p.origin,
            normal: p.normal,
            active: p.active,
        });
    }
    let mut sets = Vec::with_capacity(scene_sections.len());
    for section in scene_sections {
        let set = section.map(|captured| match captured {
            Some(p) if p.active => {
                let found = planes.iter().find(|q| {
                    sections_match(
                        Some(SectionPlaneState { active: true, ..p }),
                        Some(SectionPlaneState {
                            active: true,
                            ..q.state()
                        }),
                    )
                });
                let id = match found {
                    Some(q) => q.id,
                    None => {
                        let id = planes.iter().map(|q| q.id).max().unwrap_or(0) + 1;
                        let name = next_plane_name(&planes);
                        planes.push(SectionPlane {
                            id,
                            name,
                            origin: p.origin,
                            normal: p.normal,
                            active: false,
                        });
                        id
                    }
                };
                BTreeSet::from([id])
            }
            _ => BTreeSet::new(),
        });
        sets.push(set);
    }
    (planes, sets)
}

/// The plane through `plane` carried by `pose`: the origin moves like any
/// point, and the normal stays on the side it was on
/// ([`Transform::apply_plane_keeping_side`]), so the side the cut removes
/// is carried with it. `None` when the pose is singular or the result is
/// not finite.
fn posed_plane(plane: &SectionPlane, pose: &Transform) -> Option<(Point3, Vec3)> {
    let carried = Plane::from_point_normal(plane.origin, plane.normal).ok()?;
    let normal = pose.apply_plane_keeping_side(&carried).ok()?.normal();
    let origin = pose.apply_point(plane.origin);
    let state = SectionPlaneState {
        origin,
        normal,
        active: plane.active,
    };
    validate_section_plane(&state).ok()?;
    Some((origin, normal))
}

impl Document {
    /// Every section plane, in the order they were placed.
    pub fn section_planes(&self) -> &[SectionPlane] {
        &self.section_planes
    }

    /// The section plane with id `id`.
    pub fn section_plane_by_id(&self, id: u64) -> Result<&SectionPlane, DocumentError> {
        self.section_planes
            .iter()
            .find(|p| p.id == id)
            .ok_or(DocumentError::UnknownSectionPlane)
    }

    /// The name the next placed plane gets when none is given.
    pub fn next_section_plane_name(&self) -> String {
        next_plane_name(&self.section_planes)
    }

    /// Places a new section plane and returns its id. An empty or missing
    /// name falls back to "Section Plane N". Undoable.
    ///
    /// # Errors
    /// [`DocumentError::InvalidSectionPlane`] for a non-unit or non-finite
    /// normal or a non-finite origin; the document is untouched.
    pub fn add_section_plane(
        &mut self,
        name: Option<String>,
        origin: Point3,
        normal: Vec3,
        active: bool,
    ) -> Result<u64, DocumentError> {
        validate_section_plane(&SectionPlaneState {
            origin,
            normal,
            active,
        })?;
        let before = self.section_planes.clone();
        let id = self.mint_section_plane_id();
        let name = match name {
            Some(n) if !n.trim().is_empty() => n,
            _ => next_plane_name(&self.section_planes),
        };
        self.section_planes.push(SectionPlane {
            id,
            name,
            origin,
            normal,
            active,
        });
        self.record_section_planes(before, SectionPlaneEdit::Add);
        Ok(id)
    }

    /// Changes a plane's name, origin or normal. An empty name falls back
    /// to "Section Plane N". A patch that changes nothing records nothing.
    /// Undoable.
    ///
    /// # Errors
    /// - [`DocumentError::UnknownSectionPlane`] for an id no plane has.
    /// - [`DocumentError::InvalidSectionPlane`] for a non-unit or
    ///   non-finite normal or a non-finite origin.
    ///
    /// On `Err` the document is untouched.
    pub fn update_section_plane(
        &mut self,
        id: u64,
        patch: SectionPlanePatch,
    ) -> Result<(), DocumentError> {
        let index = self.section_plane_index(id)?;
        let mut plane = self.section_planes[index].clone();
        if let Some(origin) = patch.origin {
            plane.origin = origin;
        }
        if let Some(normal) = patch.normal {
            plane.normal = normal;
        }
        validate_section_plane(&plane.state())?;
        let renamed = match patch.name {
            Some(n) => {
                let others: Vec<SectionPlane> = self
                    .section_planes
                    .iter()
                    .filter(|p| p.id != id)
                    .cloned()
                    .collect();
                let n = if n.trim().is_empty() {
                    next_plane_name(&others)
                } else {
                    n
                };
                let changed = n != plane.name;
                plane.name = n;
                changed
            }
            None => false,
        };
        if plane == self.section_planes[index] {
            return Ok(());
        }
        let moved = plane.origin != self.section_planes[index].origin
            || plane.normal != self.section_planes[index].normal;
        let before = self.section_planes.clone();
        self.section_planes[index] = plane;
        let edit = if moved || !renamed {
            SectionPlaneEdit::Move
        } else {
            SectionPlaneEdit::Rename
        };
        self.record_section_planes(before, edit);
        Ok(())
    }

    /// Moves a plane through `pose` (the Move and Rotate tools): see
    /// [`posed_plane`]. Undoable.
    ///
    /// # Errors
    /// - [`DocumentError::UnknownSectionPlane`] for an id no plane has.
    /// - [`DocumentError::InvalidSectionPlane`] when `pose` is singular or
    ///   takes the plane out of finite space.
    pub fn transform_section_plane(
        &mut self,
        id: u64,
        pose: &Transform,
    ) -> Result<(), DocumentError> {
        let index = self.section_plane_index(id)?;
        let (origin, normal) = posed_plane(&self.section_planes[index], pose)
            .ok_or(DocumentError::InvalidSectionPlane)?;
        self.update_section_plane(
            id,
            SectionPlanePatch {
                name: None,
                origin: Some(origin),
                normal: Some(normal),
            },
        )
    }

    /// Turns a plane on or off; the other planes keep their state. Setting the state a plane already has records nothing. Undoable.
    ///
    /// # Errors
    /// [`DocumentError::UnknownSectionPlane`] for an id no plane has.
    pub fn set_section_plane_active(&mut self, id: u64, active: bool) -> Result<(), DocumentError> {
        let index = self.section_plane_index(id)?;
        if self.section_planes[index].active == active {
            return Ok(());
        }
        let before = self.section_planes.clone();
        self.section_planes[index].active = active;
        let edit = if active {
            SectionPlaneEdit::Activate
        } else {
            SectionPlaneEdit::Deactivate
        };
        self.record_section_planes(before, edit);
        Ok(())
    }

    /// Deletes a plane. A Scene that turned it on keeps the id, counted as
    /// a stale reference, so an undo of the delete links it again.
    /// Undoable.
    ///
    /// # Errors
    /// [`DocumentError::UnknownSectionPlane`] for an id no plane has.
    pub fn remove_section_plane(&mut self, id: u64) -> Result<(), DocumentError> {
        let index = self.section_plane_index(id)?;
        let before = self.section_planes.clone();
        self.section_planes.remove(index);
        self.record_section_planes(before, SectionPlaneEdit::Delete);
        Ok(())
    }

    // ------------------------------------------------- the baseline view

    /// The document's section plane as the baseline keys hold it (design
    /// §4): the first active plane, else the first plane, inactive; `None`
    /// without planes.
    pub fn section_plane(&self) -> Option<SectionPlaneState> {
        baseline_plane(&self.section_planes)
    }

    /// Places or moves "the" section plane, for callers of the one-plane
    /// model (importers, the API's section commands): the first active plane,
    /// else the first one, takes `plane`'s position and state; without
    /// planes one is added. Not an undo step, as before planes were model
    /// data. Refuses a non-unit or non-finite normal or a non-finite
    /// origin (rule 4: typed refusal, no silent normalization).
    pub fn set_section_plane(&mut self, plane: SectionPlaneState) -> Result<(), DocumentError> {
        validate_section_plane(&plane)?;
        let index = self.section_planes.iter().position(|p| p.active).or(
            if self.section_planes.is_empty() {
                None
            } else {
                Some(0)
            },
        );
        let index = match index {
            Some(i) => i,
            None => {
                let id = self.mint_section_plane_id();
                let name = next_plane_name(&self.section_planes);
                self.section_planes.push(SectionPlane {
                    id,
                    name,
                    origin: plane.origin,
                    normal: plane.normal,
                    active: false,
                });
                self.section_planes.len() - 1
            }
        };
        let p = &mut self.section_planes[index];
        p.origin = plane.origin;
        p.normal = plane.normal;
        p.active = plane.active;
        self.refresh_scene_sections();
        Ok(())
    }

    /// Removes "the" section plane of the one-plane model: the first active
    /// plane, else the first one. Not an undo step.
    pub fn clear_section_plane(&mut self) {
        let index = self.section_planes.iter().position(|p| p.active).or(
            if self.section_planes.is_empty() {
                None
            } else {
                Some(0)
            },
        );
        if let Some(i) = index {
            self.section_planes.remove(i);
            self.refresh_scene_sections();
        }
    }

    // ------------------------------------------------------------ internals

    fn section_plane_index(&self, id: u64) -> Result<usize, DocumentError> {
        self.section_planes
            .iter()
            .position(|p| p.id == id)
            .ok_or(DocumentError::UnknownSectionPlane)
    }

    pub(crate) fn mint_section_plane_id(&mut self) -> u64 {
        let floor = self.section_planes.iter().map(|p| p.id).max().unwrap_or(0);
        let id = self.next_section_plane_id.max(floor + 1);
        self.next_section_plane_id = id + 1;
        id
    }

    /// Brings every Scene's baseline `section` in step with the planes it
    /// turns on, so the readers of that key (Shop Mode, the headless
    /// renderer, the exporters) see where the plane is now.
    pub(crate) fn refresh_scene_sections(&mut self) {
        let planes = &self.section_planes;
        for scene in &mut self.scenes {
            if let Some(set) = &scene.section_planes {
                scene.section = Some(baseline_scene_section(planes, set));
            }
        }
    }

    /// Reads the planes from the baseline keys and, when present, from
    /// the `hefty-section-planes` feature (`feature`): the planes and, by
    /// Scene sid, the planes each Scene turns on. Run once at the end of a
    /// load or an import.
    ///
    /// Where an older Hew changed the baseline keys after Hefty wrote the
    /// feature, the baseline wins: a document plane that differs from the
    /// planes' baseline view is written into the plane it stands for (or
    /// removes it, when the older Hew removed the plane), and a Scene whose
    /// `section` differs from what its set says is read from its `section`
    /// again.
    pub(crate) fn settle_section_planes(
        &mut self,
        doc_plane: Option<SectionPlaneState>,
        feature: Option<SectionPlanesFeature>,
    ) {
        let scene_sections: Vec<Option<Option<SectionPlaneState>>> =
            self.scenes.iter().map(|s| s.section).collect();
        match feature {
            None => {
                let (planes, sets) = derive_from_baseline(doc_plane, &scene_sections);
                self.section_planes = planes;
                for (scene, set) in self.scenes.iter_mut().zip(sets) {
                    scene.section_planes = set;
                }
            }
            Some(f) => {
                self.section_planes = f.planes;
                if !sections_match(baseline_plane(&self.section_planes), doc_plane) {
                    let target = self.section_planes.iter().position(|p| p.active).or(
                        if self.section_planes.is_empty() {
                            None
                        } else {
                            Some(0)
                        },
                    );
                    match (doc_plane, target) {
                        (None, Some(i)) => {
                            self.section_planes.remove(i);
                        }
                        (Some(p), Some(i)) => {
                            let q = &mut self.section_planes[i];
                            q.origin = p.origin;
                            q.normal = p.normal;
                            q.active = p.active;
                        }
                        (Some(p), None) => {
                            let id = self.mint_section_plane_id();
                            let name = next_plane_name(&self.section_planes);
                            self.section_planes.push(SectionPlane {
                                id,
                                name,
                                origin: p.origin,
                                normal: p.normal,
                                active: p.active,
                            });
                        }
                        (None, None) => {}
                    }
                }
                for scene in &mut self.scenes {
                    let set = f
                        .scenes
                        .iter()
                        .find(|(sid, _)| *sid == scene.sid)
                        .map(|(_, set)| set.clone());
                    scene.section_planes = match (scene.section, set) {
                        (None, _) => None,
                        (Some(captured), Some(set))
                            if sections_match(
                                captured,
                                baseline_scene_section(&self.section_planes, &set),
                            ) =>
                        {
                            Some(set)
                        }
                        _ => None,
                    };
                }
                // A Scene the feature does not cover (added or recaptured
                // by an older Hew) is read from its `section`.
                for i in 0..self.scenes.len() {
                    let Some(captured) = self.scenes[i].section else {
                        continue;
                    };
                    if self.scenes[i].section_planes.is_some() {
                        continue;
                    }
                    let set = self.match_or_add_plane(captured);
                    self.scenes[i].section_planes = Some(set);
                }
            }
        }
        let floor = self.section_planes.iter().map(|p| p.id).max().unwrap_or(0);
        self.next_section_plane_id = self.next_section_plane_id.max(floor + 1);
        self.refresh_scene_sections();
    }

    /// The set a Scene that captured `captured` by value turns on, adding
    /// an inactive plane for an active cut no plane matches.
    pub(crate) fn match_or_add_plane(
        &mut self,
        captured: Option<SectionPlaneState>,
    ) -> BTreeSet<u64> {
        let Some(p) = captured.filter(|p| p.active) else {
            return BTreeSet::new();
        };
        let found = self.section_planes.iter().find(|q| {
            sections_match(
                Some(p),
                Some(SectionPlaneState {
                    active: true,
                    ..q.state()
                }),
            )
        });
        let id = match found {
            Some(q) => q.id,
            None => {
                let id = self.mint_section_plane_id();
                let name = next_plane_name(&self.section_planes);
                self.section_planes.push(SectionPlane {
                    id,
                    name,
                    origin: p.origin,
                    normal: p.normal,
                    active: false,
                });
                id
            }
        };
        BTreeSet::from([id])
    }

    /// The `hefty-section-planes` text a save writes, or `None` when the
    /// baseline keys say everything: reading them back gives these planes
    /// with these ids and these Scene sets.
    pub(crate) fn section_planes_feature_text(&self) -> Option<String> {
        let scene_sections: Vec<Option<Option<SectionPlaneState>>> =
            self.scenes.iter().map(|s| s.section).collect();
        let (planes, sets) = derive_from_baseline(self.section_plane(), &scene_sections);
        let own_sets: Vec<Option<BTreeSet<u64>>> = self
            .scenes
            .iter()
            .map(|s| s.section_planes.clone())
            .collect();
        if planes == self.section_planes && sets == own_sets {
            return None;
        }
        Some(
            SectionPlanesFeature {
                planes: self.section_planes.clone(),
                scenes: self
                    .scenes
                    .iter()
                    .filter_map(|s| s.section_planes.clone().map(|set| (s.sid, set)))
                    .collect(),
            }
            .to_text(),
        )
    }
}

/// The data of the `hefty-section-planes` feature: the planes, and by
/// Scene sid the ids of the planes each Scene turns on.
#[derive(Debug, Clone, PartialEq, Default)]
pub(crate) struct SectionPlanesFeature {
    pub planes: Vec<SectionPlane>,
    pub scenes: Vec<(u64, BTreeSet<u64>)>,
}

impl SectionPlanesFeature {
    /// The compact JSON text of the top-level `section_planes` key:
    /// `{"planes":[{"id","name","origin","normal","active"}],
    /// "scenes":[{"sid","on":[ids]}]}`.
    pub(crate) fn to_text(&self) -> String {
        let planes: Vec<serde_json::Value> = self
            .planes
            .iter()
            .map(|p| {
                serde_json::json!({
                    "id": p.id,
                    "name": p.name,
                    "origin": [p.origin.x, p.origin.y, p.origin.z],
                    "normal": [p.normal.x, p.normal.y, p.normal.z],
                    "active": p.active,
                })
            })
            .collect();
        let scenes: Vec<serde_json::Value> = self
            .scenes
            .iter()
            .map(|(sid, set)| {
                serde_json::json!({
                    "sid": sid,
                    "on": set.iter().copied().collect::<Vec<u64>>(),
                })
            })
            .collect();
        serde_json::to_string(&serde_json::json!({
            "planes": planes,
            "scenes": scenes,
        }))
        .expect("plain JSON serializes")
    }

    /// Reads [`Self::to_text`]'s form. `None` for anything else: a plane
    /// without a unit normal, a repeated plane id, an empty name, or a
    /// Scene listed twice.
    pub(crate) fn parse(raw: &str) -> Option<SectionPlanesFeature> {
        let v: serde_json::Value = serde_json::from_str(raw).ok()?;
        let obj = v.as_object()?;
        let triple = |v: &serde_json::Value| -> Option<[f64; 3]> {
            let a = v.as_array()?;
            if a.len() != 3 {
                return None;
            }
            Some([a[0].as_f64()?, a[1].as_f64()?, a[2].as_f64()?])
        };
        let mut planes = Vec::new();
        let mut ids = BTreeSet::new();
        for p in obj.get("planes")?.as_array()? {
            let id = p.get("id")?.as_u64()?;
            if id == 0 || !ids.insert(id) {
                return None;
            }
            let name = p.get("name")?.as_str()?.to_string();
            if name.trim().is_empty() {
                return None;
            }
            let o = triple(p.get("origin")?)?;
            let n = triple(p.get("normal")?)?;
            let active = p.get("active")?.as_bool()?;
            let plane = SectionPlane {
                id,
                name,
                origin: Point3::new(o[0], o[1], o[2]),
                normal: Vec3::new(n[0], n[1], n[2]),
                active,
            };
            validate_section_plane(&plane.state()).ok()?;
            planes.push(plane);
        }
        let mut scenes: Vec<(u64, BTreeSet<u64>)> = Vec::new();
        for s in obj.get("scenes")?.as_array()? {
            let sid = s.get("sid")?.as_u64()?;
            if scenes.iter().any(|(o, _)| *o == sid) {
                return None;
            }
            let mut set = BTreeSet::new();
            for id in s.get("on")?.as_array()? {
                set.insert(id.as_u64()?);
            }
            scenes.push((sid, set));
        }
        Some(SectionPlanesFeature { planes, scenes })
    }
}
