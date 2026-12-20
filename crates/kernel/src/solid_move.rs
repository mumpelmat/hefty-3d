//! Move a solid's corners and edges (the solid-corner-move one-pager): the
//! named vertices translate, and every face that leaves its plane folds the
//! way SketchUp folds it. Clone, change, validate (the [`crate::deform`]
//! pattern): faces are triangulated where they lie, the points move, and
//! the triangles regroup into planar faces ([`planarize`]).
//!
//! How a face folds: the corners that move cut off their own piece along
//! the chord between their unmoved neighbours (a box's top face, one
//! corner raised, folds along the diagonal between that corner's two
//! neighbours); what stays behind is the unmoved part of the face, still in
//! its plane. A face that stays planar (every corner moved alike, or moved
//! within the plane) is rebuilt where it now lies. A fold is a hard edge.
//!
//! Adapts rather than refuses: a corner moved onto another merges with it,
//! and a face that collapses goes. The one refusal is a result that passes
//! through itself ([`ShapeError::SolidMoveSelfIntersects`]).

use std::collections::{BTreeMap, BTreeSet};

use crate::geom2d::{segments_intersect, signed_area_on_plane};
use crate::ids::VertexId;
use crate::math::{Plane, Point3, Vec3};
use crate::patch::{EdgeMeta, TriSoup, planarize, self_intersection_charged};
use crate::shape_error::ShapeError;
use crate::tol;
use crate::topo::{Object, WatertightState};
use crate::triangulate::triangulate_face;

/// A fold whose two faces' normals differ by less than this (radians) is
/// not a fold: the seam stays soft.
const FOLD_MIN_ANGLE: f64 = 1e-6;

impl Object {
    /// The vertices of `self` at `points` (each within
    /// [`tol::POINT_MERGE`] of one), in the order given, duplicates once.
    /// `None` when a point matches no vertex, or no point is given.
    pub fn vertices_at(&self, points: &[Point3]) -> Option<Vec<VertexId>> {
        if points.is_empty() {
            return None;
        }
        let mut out: Vec<VertexId> = Vec::with_capacity(points.len());
        for &p in points {
            let found = self
                .vertices()
                .iter()
                .filter(|(_, v)| (v.position - p).length() <= tol::POINT_MERGE)
                .min_by(|a, b| {
                    (a.1.position - p)
                        .length()
                        .total_cmp(&(b.1.position - p).length())
                })
                .map(|(id, _)| id)?;
            if !out.contains(&found) {
                out.push(found);
            }
        }
        Some(out)
    }

    /// `self` with `vertices` moved by `delta`, the faces around them
    /// folded where they leave their plane. A move shorter than
    /// [`tol::MAKING`] gives `self` back unchanged.
    ///
    /// # Errors
    /// - [`ShapeError::ShapeNeedsSolid`] — `self` is not watertight.
    /// - [`ShapeError::SolidMoveSelfIntersects`] — the result would pass
    ///   through itself (a corner dragged through the opposite face).
    /// - [`ShapeError::ShapeDegenerate`] — the rebuild produced invalid
    ///   topology (a kernel bug channel).
    pub fn moved_vertices(&self, vertices: &[VertexId], delta: Vec3) -> Result<Object, ShapeError> {
        if self.watertight() != WatertightState::Watertight {
            return Err(ShapeError::ShapeNeedsSolid);
        }
        if delta.length() < tol::MAKING || vertices.is_empty() {
            return Ok(self.clone());
        }

        // Every vertex once, in slot order; the moved ones by index.
        let mut index: BTreeMap<VertexId, u32> = BTreeMap::new();
        let mut before: Vec<Point3> = Vec::with_capacity(self.vertices().len());
        for (vid, v) in self.vertices() {
            index.insert(vid, before.len() as u32);
            before.push(v.position);
        }
        let moved: BTreeSet<u32> = vertices
            .iter()
            .filter_map(|v| index.get(v).copied())
            .collect();
        if moved.is_empty() {
            return Ok(self.clone());
        }
        let after: Vec<Point3> = before
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                if moved.contains(&(i as u32)) {
                    p + delta
                } else {
                    p
                }
            })
            .collect();

        let loop_ids = |lid| -> Vec<u32> {
            self.loop_half_edges(lid)
                .map(|h| index[&self.half_edges()[h].origin])
                .collect()
        };
        let at = |pts: &[Point3], ids: &[u32]| -> Vec<Point3> {
            ids.iter().map(|&i| pts[i as usize]).collect()
        };

        let mut soup = TriSoup {
            points: after.clone(),
            ..TriSoup::default()
        };
        for (fi, (_, f)) in self.faces().iter().enumerate() {
            let attrs = f.attrs();
            let normal = f.plane.normal();
            let outer = loop_ids(f.outer_loop);
            let holes: Vec<Vec<u32>> = f.inner_loops.iter().map(|&l| loop_ids(l)).collect();
            let touched = outer
                .iter()
                .chain(holes.iter().flatten())
                .any(|i| moved.contains(i));
            let mut push = |tris: Vec<[u32; 3]>| {
                for t in tris {
                    soup.tris.push((t, fi as u32, attrs));
                }
            };

            // Untouched, or still planar where it now lies: one piece,
            // triangulated in its new position.
            let new_outer = at(&after, &outer);
            let planar_now = !touched
                || Plane::from_polygon(&new_outer).is_ok_and(|pl| {
                    pl.normal().dot(normal) > 0.0
                        && outer.iter().chain(holes.iter().flatten()).all(|&i| {
                            pl.signed_distance(after[i as usize]).abs() <= tol::PLANE_DIST
                        })
                });
            if planar_now {
                let new_normal = if touched {
                    Plane::from_polygon(&new_outer).map_or(normal, |pl| pl.normal())
                } else {
                    normal
                };
                let hole_pts: Vec<Vec<Point3>> = holes.iter().map(|h| at(&after, h)).collect();
                let tris = triangulate_face(&new_outer, &hole_pts, new_normal)
                    .map_err(|_| ShapeError::SolidMoveSelfIntersects)?;
                let all: Vec<u32> = outer
                    .iter()
                    .chain(holes.iter().flatten())
                    .copied()
                    .collect();
                push(
                    tris.into_iter()
                        .map(|t| [all[t[0]], all[t[1]], all[t[2]]])
                        .collect(),
                );
                continue;
            }

            // Folds: cut off each run of moved corners along the chord
            // between its unmoved neighbours, triangulated where the face
            // lay; fall back to the whole face's triangulation when a chord
            // would leave the face.
            let pieces = if holes.is_empty() {
                fold_pieces(&before, &outer, &moved, normal)
                    .or_else(|| ridge_pieces(&before, &outer, &moved, normal))
            } else {
                None
            };
            let pieces = pieces.unwrap_or_else(|| vec![(outer.clone(), holes.clone())]);
            for (ring, piece_holes) in pieces {
                let hole_pts: Vec<Vec<Point3>> =
                    piece_holes.iter().map(|h| at(&before, h)).collect();
                let tris = triangulate_face(&at(&before, &ring), &hole_pts, normal)
                    .map_err(|_| ShapeError::ShapeDegenerate)?;
                let all: Vec<u32> = ring
                    .iter()
                    .chain(piece_holes.iter().flatten())
                    .copied()
                    .collect();
                push(
                    tris.into_iter()
                        .map(|t| [all[t[0]], all[t[1]], all[t[2]]])
                        .collect(),
                );
            }
        }

        // The edges keep their metadata; a curve claim stays only on an
        // edge neither end of which moved.
        for (eid, e) in self.edges() {
            let Some((a, b)) = self.edge_vertex_ids(eid) else {
                continue;
            };
            let (a, b) = (index[&a], index[&b]);
            let still = !moved.contains(&a) && !moved.contains(&b);
            soup.original_edges.insert(
                (a.min(b), a.max(b)),
                EdgeMeta {
                    soft: e.soft,
                    crease: e.crease,
                    curve: if still { e.curve } else { None },
                    polygon: if still { e.polygon } else { None },
                },
            );
        }

        merge_coincident(&mut soup);
        if soup.tris.len() < 4 {
            return Err(ShapeError::SolidMoveSelfIntersects);
        }

        let mut patch = planarize(self, &soup);
        patch.expect_watertight = true;
        harden_folds(&mut patch, &soup);
        let result = self
            .apply_patch(&patch)
            .map_err(|_| ShapeError::SolidMoveSelfIntersects)?;
        let obj = result.object;
        if obj.signed_volume() <= 0.0 {
            return Err(ShapeError::SolidMoveSelfIntersects);
        }
        let crossing = self_intersection_charged(&obj, 1, &mut |_, _| true)
            .map_err(|()| ShapeError::ShapeDegenerate)?;
        if crossing.is_some() {
            return Err(ShapeError::SolidMoveSelfIntersects);
        }
        Ok(obj)
    }
}

/// A nonplanar face's pieces: one per run of moved corners (the run and its
/// two unmoved neighbours) and the unmoved rest, each a ring of point
/// indices CCW about `normal` where the face lay. `None` when a chord would
/// leave the face or a piece would turn over.
#[allow(clippy::type_complexity)]
fn fold_pieces(
    before: &[Point3],
    outer: &[u32],
    moved: &BTreeSet<u32>,
    normal: Vec3,
) -> Option<Vec<(Vec<u32>, Vec<Vec<u32>>)>> {
    let n = outer.len();
    let is_moved = |k: usize| moved.contains(&outer[k % n]);
    // Start at an unmoved corner that follows a moved one, so runs never
    // wrap around the start.
    let start = (0..n).find(|&k| !is_moved(k) && is_moved(k + n - 1))?;
    let mut rest: Vec<u32> = Vec::new();
    let mut pieces: Vec<(Vec<u32>, Vec<Vec<u32>>)> = Vec::new();
    let mut chords: Vec<(u32, u32)> = Vec::new();
    let mut k = 0;
    while k < n {
        let i = (start + k) % n;
        if !is_moved(i) {
            rest.push(outer[i]);
            k += 1;
            continue;
        }
        // A run of moved corners from i; its neighbours are unmoved.
        let prev = outer[(i + n - 1) % n];
        let mut run = vec![prev];
        while k < n && is_moved((start + k) % n) {
            run.push(outer[(start + k) % n]);
            k += 1;
        }
        let next = outer[(start + k) % n];
        run.push(next);
        chords.push((prev, next));
        pieces.push((run, Vec::new()));
    }
    if rest.len() >= 3 {
        pieces.push((rest, Vec::new()));
    } else if pieces.len() > 1 {
        // Too little stays behind to stand alone: no clean cut.
        return None;
    }
    // Every piece winds like the face, and no chord crosses the boundary.
    let pts = |ring: &[u32]| -> Vec<Point3> { ring.iter().map(|&i| before[i as usize]).collect() };
    let face_area = signed_area_on_plane(&pts(outer), normal);
    for (ring, _) in &pieces {
        let a = signed_area_on_plane(&pts(ring), normal);
        if a <= tol::POINT_MERGE * tol::POINT_MERGE || a > face_area + tol::POINT_MERGE {
            return None;
        }
    }
    for &(p, q) in &chords {
        for e in 0..n {
            let (r, s) = (outer[e], outer[(e + 1) % n]);
            if r == p || r == q || s == p || s == q {
                continue;
            }
            if segments_intersect(
                before[p as usize],
                before[q as usize],
                before[r as usize],
                before[s as usize],
            ) {
                return None;
            }
        }
    }
    Some(pieces)
}

/// A face with exactly two moved corners apart from each other, whose own
/// cut-offs do not work (each sits on a straight run of the boundary, as a
/// ridge's ends do on a box top): the face splits along the chord between
/// them, the ridge, so each half can tilt as one roof plane.
#[allow(clippy::type_complexity)]
fn ridge_pieces(
    before: &[Point3],
    outer: &[u32],
    moved: &BTreeSet<u32>,
    normal: Vec3,
) -> Option<Vec<(Vec<u32>, Vec<Vec<u32>>)>> {
    let n = outer.len();
    let at: Vec<usize> = (0..n).filter(|&k| moved.contains(&outer[k])).collect();
    let [i, j] = at[..] else {
        return None;
    };
    if j - i == 1 || (i == 0 && j == n - 1) {
        return None;
    }
    let half = |from: usize, to: usize| -> Vec<u32> {
        let mut ring = Vec::new();
        let mut k = from;
        loop {
            ring.push(outer[k]);
            if k == to {
                break;
            }
            k = (k + 1) % n;
        }
        ring
    };
    let pieces = vec![(half(i, j), Vec::new()), (half(j, i), Vec::new())];
    let pts = |ring: &[u32]| -> Vec<Point3> { ring.iter().map(|&k| before[k as usize]).collect() };
    for (ring, _) in &pieces {
        if signed_area_on_plane(&pts(ring), normal) <= tol::POINT_MERGE * tol::POINT_MERGE {
            return None;
        }
    }
    let (p, q) = (outer[i], outer[j]);
    for e in 0..n {
        let (r, s) = (outer[e], outer[(e + 1) % n]);
        if r == p || r == q || s == p || s == q {
            continue;
        }
        if segments_intersect(
            before[p as usize],
            before[q as usize],
            before[r as usize],
            before[s as usize],
        ) {
            return None;
        }
    }
    Some(pieces)
}

/// Points within [`tol::POINT_MERGE`] of each other become one (the lower
/// index); triangles that lose a corner or their area go, and so do the
/// edges that collapse.
fn merge_coincident(soup: &mut TriSoup) {
    let n = soup.points.len();
    let mut to: Vec<u32> = (0..n as u32).collect();
    for i in 0..n {
        if to[i] != i as u32 {
            continue;
        }
        for j in i + 1..n {
            if to[j] == j as u32 && (soup.points[i] - soup.points[j]).length() <= tol::POINT_MERGE {
                to[j] = i as u32;
            }
        }
    }
    if to.iter().enumerate().all(|(i, &t)| t == i as u32) {
        return;
    }
    let points = soup.points.clone();
    soup.tris.retain_mut(|(t, _, _)| {
        for c in t.iter_mut() {
            *c = to[*c as usize];
        }
        if t[0] == t[1] || t[1] == t[2] || t[0] == t[2] {
            return false;
        }
        let (a, b, c) = (
            points[t[0] as usize],
            points[t[1] as usize],
            points[t[2] as usize],
        );
        (b - a).cross(c - a).length() > tol::POINT_MERGE * tol::POINT_MERGE
    });
    let edges = std::mem::take(&mut soup.original_edges);
    for ((a, b), meta) in edges {
        let (a, b) = (to[a as usize], to[b as usize]);
        if a != b {
            soup.original_edges
                .entry((a.min(b), a.max(b)))
                .or_insert(meta);
        }
    }
}

/// Seams between two faces of one source face that do not lie in one plane
/// are folds: hard edges, as SketchUp draws them.
fn harden_folds(patch: &mut crate::patch::PolyPatch, soup: &TriSoup) {
    let mut faces_of: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    for (fi, f) in patch.add.iter().enumerate() {
        for lp in std::iter::once(&f.outer).chain(f.holes.iter()) {
            for k in 0..lp.len() {
                let (a, b) = (lp[k], lp[(k + 1) % lp.len()]);
                faces_of.entry((a.min(b), a.max(b))).or_default().push(fi);
            }
        }
    }
    let normal = |fi: usize| -> Option<Vec3> {
        let ring: Vec<Point3> = patch.add[fi]
            .outer
            .iter()
            .map(|&i| soup.points[i])
            .collect();
        Plane::from_polygon(&ring).ok().map(|p| p.normal())
    };
    let pairs: Vec<(usize, usize)> = patch
        .edge_meta
        .iter()
        .filter(|((a, b), m)| m.soft && !soup.original_edges.contains_key(&(*a as u32, *b as u32)))
        .map(|(&k, _)| k)
        .collect();
    for key in pairs {
        let Some(fs) = faces_of.get(&key) else {
            continue;
        };
        if fs.len() != 2 {
            continue;
        }
        let (Some(n0), Some(n1)) = (normal(fs[0]), normal(fs[1])) else {
            continue;
        };
        // The sine of the angle between unit normals, or any turn past 90°.
        let folds = n0.cross(n1).length() > FOLD_MIN_ANGLE || n0.dot(n1) < 0.0;
        if folds && let Some(m) = patch.edge_meta.get_mut(&key) {
            m.soft = false;
        }
    }
}
