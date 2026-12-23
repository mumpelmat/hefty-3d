//! Executable specs for where a texture lies on a face without a UV frame
//! (`kernel::TextureAxes`) and the `hefty-texture-axes` feature
//! (HEW_FILE_FORMAT.md, Defined features, §4.5): upright on a wall, riding
//! with its solid, and unchanged in a file from before the feature.

use crate::common;

use common::format_scan as raw;
use kernel::{
    BooleanOp, Document, FaceId, ImageFormat, Material, MaterialId, MaterialScope, NodeId,
    ObjectId, Plane, Point3, Rgba8, Texture, Transform, UvFrame, Vec3,
};
use serde_json::Value;

const FEATURE: &str = "hefty-texture-axes";
const SIZE: [f64; 2] = [0.5, 0.25];

fn v(x: f64, y: f64, z: f64) -> Vec3 {
    Vec3::new(x, y, z)
}

fn boxed(doc: &mut Document, x: f64, w: f64) -> ObjectId {
    let ground = Plane::from_polygon(&[
        Point3::new(0.0, 0.0, 0.0),
        Point3::new(1.0, 0.0, 0.0),
        Point3::new(0.0, 1.0, 0.0),
    ])
    .unwrap();
    let s = doc.add_sketch(ground);
    let c = [(x, 0.0), (x + w, 0.0), (x + w, 1.0), (x, 1.0)];
    for i in 0..4 {
        let ((ax, ay), (bx, by)) = (c[i], c[(i + 1) % 4]);
        doc.sketch_mut(s)
            .unwrap()
            .add_segment(Point3::new(ax, ay, 0.0), Point3::new(bx, by, 0.0))
            .unwrap();
    }
    let r = doc.extrudable_regions(s).unwrap()[0];
    doc.extrude_region(s, r, 1.0).unwrap().0
}

fn brick(doc: &mut Document, name: &str, world_size: [f64; 2]) -> MaterialId {
    doc.add_material(Material::textured(
        name,
        Rgba8::rgb(255, 255, 255),
        Texture {
            image: vec![1, 2, 3],
            format: ImageFormat::Png,
            world_size,
        },
    ))
}

/// The face of `o` whose outward normal is `n`.
fn facing(doc: &Document, o: ObjectId, n: Vec3) -> FaceId {
    doc.object(o)
        .unwrap()
        .faces()
        .iter()
        .find(|(_, f)| f.plane.normal().approx_eq(n, 1e-9))
        .map(|(id, _)| id)
        .expect("a face that way")
}

/// How the face of `o` that faces `n` shows a tile of [`SIZE`].
fn shown(doc: &Document, o: ObjectId, n: Vec3) -> UvFrame {
    let f = facing(doc, o, n);
    let own = doc.object(o).unwrap().faces()[f].uv_frame;
    own.unwrap_or_else(|| doc.face_default_uv_frame(o, f, SIZE).unwrap())
}

/// Whether the picture's top points along `up` in `frame`.
fn top_is(frame: UvFrame, up: Vec3) -> bool {
    frame.t.normalized().unwrap().approx_eq(up, 1e-9)
}

fn near(a: [f64; 2], b: [f64; 2]) -> bool {
    (a[0] - b[0]).abs() < 1e-9 && (a[1] - b[1]).abs() < 1e-9
}

fn manifest(bytes: &[u8]) -> Value {
    let zip = raw::read_zip(bytes).unwrap();
    let (_, text) = zip.iter().find(|(n, _)| n == "manifest.json").unwrap();
    serde_json::from_slice(text).unwrap()
}

fn with_manifest(bytes: &[u8], patch: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut zip = raw::read_zip(bytes).unwrap();
    let entry = zip.iter_mut().find(|(n, _)| n == "manifest.json").unwrap();
    let mut m: Value = serde_json::from_slice(&entry.1).unwrap();
    patch(&mut m);
    entry.1 = serde_json::to_vec_pretty(&m).unwrap();
    raw::write_zip(&zip)
}

/// `doc` as a release from before the feature would have written it.
fn older_file(doc: &Document) -> Vec<u8> {
    with_manifest(&doc.save(), |m| {
        let m = m.as_object_mut().unwrap();
        m.remove("features");
        m.remove("needs_hew");
        m.insert("format_version".into(), 33.into());
        for o in m["objects"].as_array_mut().unwrap() {
            o.as_object_mut().unwrap().remove("texture_axes");
        }
    })
}

const FRONT: Vec3 = Vec3 {
    x: 0.0,
    y: -1.0,
    z: 0.0,
};
const UP: Vec3 = Vec3 {
    x: 0.0,
    y: 0.0,
    z: 1.0,
};

// ------------------------------------------------------------- the rule

#[test]
fn a_picture_stands_upright_on_every_wall_and_faces_north_on_a_floor() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    for n in [FRONT, -FRONT, v(1.0, 0.0, 0.0), v(-1.0, 0.0, 0.0)] {
        assert!(top_is(shown(&doc, o, n), UP), "{n:?}");
    }
    for n in [UP, -UP] {
        assert!(top_is(shown(&doc, o, n), v(0.0, 1.0, 0.0)), "{n:?}");
    }
}

// ----------------------------------------------------- it rides with it

#[test]
fn a_moved_and_turned_solid_takes_its_pattern_along_and_undo_brings_it_back() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let before = shown(&doc, o, FRONT);
    let bytes = doc.save();
    let t = Transform::rotation(v(1.0, 0.0, 0.0), 0.5)
        .unwrap()
        .then(&Transform::translation(v(0.123, 4.0, 5.0)));
    doc.transform_object(o, &t).unwrap();
    let after = shown(&doc, o, t.apply_vector(FRONT));
    for p in [Point3::new(0.0, 0.0, 0.0), Point3::new(1.0, 0.0, 1.0)] {
        assert!(near(before.apply(p), after.apply(t.apply_point(p))));
    }
    doc.undo().unwrap();
    assert_eq!(doc.save(), bytes);
    doc.redo().unwrap();
    assert_eq!(shown(&doc, o, t.apply_vector(FRONT)), after);
}

#[test]
fn a_scaled_solid_shows_more_tiles_not_larger_ones() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let before = shown(&doc, o, FRONT);
    doc.transform_object(o, &Transform::scale(v(3.0, 1.0, 2.0)))
        .unwrap();
    assert_eq!(shown(&doc, o, FRONT), before);
}

#[test]
fn making_a_component_and_exploding_a_turned_copy_move_no_texture() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 3.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let before = shown(&doc, o, FRONT);
    let (def, inst, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
    let pose = doc.instance_pose(inst).unwrap();
    let corner = Point3::new(3.0, 0.0, 0.0);
    let (created, _) = doc.explode_instance(inst).unwrap();
    assert!(near(
        shown(&doc, created[0], FRONT).apply(corner),
        before.apply(corner)
    ));
    let t = Transform::rotation(v(0.0, 1.0, 0.0), 0.7).unwrap();
    let (turned, _) = doc.place_instance(def, pose.then(&t)).unwrap();
    let (created, _) = doc.explode_instance(turned).unwrap();
    let after = shown(&doc, created[0], t.apply_vector(FRONT));
    assert!(near(
        after.apply(t.apply_point(corner)),
        before.apply(corner)
    ));
}

// ------------------------------------------------------- the first paint

#[test]
fn a_solid_painted_after_it_was_turned_starts_upright() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    let t = Transform::rotation(v(0.0, 1.0, 0.0), 0.5).unwrap();
    doc.transform_object(o, &t).unwrap();
    doc.set_object_material(o, Some(m)).unwrap();
    assert!(top_is(shown(&doc, o, FRONT), UP));
    // Painting is one step, and repainting keeps the lay it has.
    let depth = doc.undo_depth();
    doc.transform_object(o, &t).unwrap();
    let lay = shown(&doc, o, FRONT);
    assert!(!top_is(lay, UP));
    let other = brick(&mut doc, "other", [1.0, 1.0]);
    doc.set_object_material(o, Some(other)).unwrap();
    assert_eq!(shown(&doc, o, FRONT), lay);
    assert_eq!(doc.undo_depth(), depth + 2);
    doc.undo().unwrap();
    doc.undo().unwrap();
    doc.undo().unwrap();
    doc.redo().unwrap();
    assert!(top_is(shown(&doc, o, FRONT), UP), "redo renews it too");
}

#[test]
fn a_material_on_a_placement_starts_its_members_upright() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.transform_object(o, &Transform::rotation(v(0.0, 1.0, 0.0), 0.5).unwrap())
        .unwrap();
    let (_, inst, _) = doc.make_component(&[NodeId::Object(o)]).unwrap();
    doc.set_instance_material(inst, Some(m)).unwrap();
    assert!(top_is(shown(&doc, o, FRONT), UP));
    let read = Document::load(&doc.save()).unwrap();
    let def = read.instance_def(read.instance_ids()[0]).unwrap();
    let NodeId::Object(member) = read.def_member_nodes(def).unwrap()[0] else {
        panic!("one solid is in it");
    };
    assert!(top_is(shown(&read, member, FRONT), UP));
}

// ------------------------------------------------------------- combining

#[test]
fn a_shifted_solid_joins_the_pattern_and_leaves_no_seam() {
    let mut doc = Document::new();
    let (a, b) = (boxed(&mut doc, 0.0, 1.0), boxed(&mut doc, 5.0, 1.0));
    let m = brick(&mut doc, "brick", SIZE);
    for o in [a, b] {
        doc.set_object_material(o, Some(m)).unwrap();
    }
    for n in [FRONT, -FRONT, UP, -UP, v(1.0, 0.0, 0.0), v(-1.0, 0.0, 0.0)] {
        doc.paint_face(b, facing(&doc, b, n), Some(m)).unwrap();
        doc.paint_face(a, facing(&doc, a, n), Some(m)).unwrap();
    }
    doc.transform_object(b, &Transform::translation(v(-4.13, 0.0, 0.0)))
        .unwrap();
    let (r, _) = doc.boolean(BooleanOp::Union, a, b).unwrap();
    let r = doc.object(r).unwrap();
    assert_eq!(r.faces().len(), 6);
    assert!(r.faces().values().all(|f| f.uv_frame.is_none()));
}

#[test]
fn a_turned_solid_keeps_its_own_lay_through_a_union() {
    let mut doc = Document::new();
    let (a, b) = (boxed(&mut doc, 0.0, 1.0), boxed(&mut doc, 0.0, 1.0));
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(a, Some(m)).unwrap();
    doc.paint_face(b, facing(&doc, b, FRONT), Some(m)).unwrap();
    let t = Transform::rotation(v(0.0, 1.0, 0.0), 0.5)
        .unwrap()
        .then(&Transform::translation(v(0.5, -0.5, 0.0)));
    doc.transform_object(b, &t).unwrap();
    let lay = shown(&doc, b, FRONT);
    let (r, _) = doc.boolean(BooleanOp::Union, a, b).unwrap();
    let kept: Vec<UvFrame> = doc
        .object(r)
        .unwrap()
        .faces()
        .values()
        .filter_map(|f| f.uv_frame)
        .collect();
    assert_eq!(kept, [lay]);
}

// -------------------------------------------------------------- the file

#[test]
fn a_file_without_a_texture_says_nothing_about_it() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    brick(&mut doc, "unused", SIZE);
    let red = doc.add_material(Material::solid("red", Rgba8::rgb(200, 0, 0)));
    doc.set_object_material(o, Some(red)).unwrap();
    doc.transform_object(o, &Transform::translation(v(1.0, 2.0, 3.0)))
        .unwrap();
    let m = manifest(&doc.save());
    assert_eq!(m["format_version"], 33);
    assert!(m["objects"][0].get("texture_axes").is_none());
}

#[test]
fn the_axes_round_trip_and_the_bytes_settle() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let first = manifest(&doc.save());
    assert_eq!(first["format_version"], 34);
    assert_eq!(first["objects"][0]["texture_axes"], serde_json::json!({}));
    assert_eq!(first["features"][FEATURE]["rule"], "keep");
    doc.transform_object(o, &Transform::rotation(v(1.0, 2.0, 3.0), 0.7).unwrap())
        .unwrap();
    let bytes = doc.save();
    let read = Document::load(&bytes).unwrap();
    assert_eq!(read.save(), bytes);
    assert_eq!(
        read.object(read.visible_object_ids()[0])
            .unwrap()
            .texture_axes(),
        doc.object(o).unwrap().texture_axes()
    );
}

#[test]
fn an_older_file_looks_as_it_did_and_keeps_its_bytes() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let old = older_file(&doc);
    let mut read = Document::load(&old).unwrap();
    let o = read.visible_object_ids()[0];
    // The projection every release before the feature drew.
    let (u, w) = kernel::triangulate::plane_basis(FRONT);
    let lay = shown(&read, o, FRONT);
    assert_eq!((lay.s, lay.t), (u * (1.0 / SIZE[0]), w * (1.0 / SIZE[1])));
    assert_eq!(manifest(&read.save())["format_version"], 33);
    assert!(manifest(&read.save()).get("features").is_none());
    // Moved, it takes the old lay along, and the file says so.
    let t = Transform::translation(v(0.1, 0.0, 0.2));
    read.transform_object(o, &t).unwrap();
    let again = Document::load(&read.save()).unwrap();
    let moved = shown(&again, again.visible_object_ids()[0], FRONT);
    let p = Point3::new(0.3, 0.0, 0.4);
    assert!(near(lay.apply(p), moved.apply(t.apply_point(p))));
}

#[test]
fn an_older_solid_stands_upright_once_none_of_its_old_textures_is_left() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let plain = boxed(&mut doc, 5.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    brick(&mut doc, "tiles", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let _ = plain;
    let mut read = Document::load(&older_file(&doc)).unwrap();
    let ids = read.visible_object_ids();
    let mats: Vec<MaterialId> = read.materials().keys().collect();
    let (o, plain) = (ids[0], ids[1]);
    // The solid that had no texture is new to it.
    read.set_object_material(plain, Some(mats[1])).unwrap();
    assert!(top_is(shown(&read, plain, FRONT), UP));
    // One face among old ones follows them.
    let front = facing(&read, o, FRONT);
    read.paint_face(o, front, Some(mats[1])).unwrap();
    assert!(!top_is(shown(&read, o, FRONT), UP));
    read.undo().unwrap();
    let before = read.save();
    read.replace_material(MaterialScope::Object(o), Some(mats[0]), Some(mats[1]))
        .unwrap();
    assert!(top_is(shown(&read, o, FRONT), UP));
    read.undo().unwrap();
    assert_eq!(read.save(), before);
    assert!(!top_is(shown(&read, o, FRONT), UP));
}

#[test]
fn a_value_this_build_cannot_read_is_a_leftover_and_the_old_lay_shows() {
    let mut doc = Document::new();
    let o = boxed(&mut doc, 0.0, 1.0);
    let m = brick(&mut doc, "brick", SIZE);
    doc.set_object_material(o, Some(m)).unwrap();
    let bad = with_manifest(&doc.save(), |m| {
        m["objects"][0]["texture_axes"] = serde_json::json!({ "x": [1, 0, 0] });
    });
    let read = Document::load(&bad).unwrap();
    assert!(!top_is(
        shown(&read, read.visible_object_ids()[0], FRONT),
        UP
    ));
    assert_eq!(
        manifest(&read.save())["objects"][0]["texture_axes"],
        serde_json::json!({ "x": [1, 0, 0] })
    );
}

/// A file a build without the feature wrote: it loads, every textured face
/// without a frame keeps the older lay, and it is written back without the
/// feature.
#[test]
fn a_file_from_before_the_feature_is_written_back_without_it() {
    let bytes = include_bytes!("golden/texture_axes_before.hew");
    let doc = Document::load(bytes).unwrap();
    let mut seen = 0;
    for o in doc.visible_object_ids() {
        let object = doc.object(o).unwrap();
        for (f, face) in object.faces() {
            let size = face
                .material
                .or(object.default_material())
                .and_then(|m| doc.materials()[m].texture.as_ref())
                .map(|t| t.world_size);
            let (Some(size), None) = (size, face.uv_frame) else {
                continue;
            };
            let (u, w) = kernel::triangulate::plane_basis(face.plane.normal());
            let lay = doc.face_default_uv_frame(o, f, size).unwrap();
            assert_eq!((lay.s, lay.t), (u * (1.0 / size[0]), w * (1.0 / size[1])));
            seen += 1;
        }
    }
    assert!(seen > 0, "the file shows a texture");
    let (was, now) = (manifest(bytes), manifest(&doc.save()));
    assert_eq!(was["format_version"], now["format_version"]);
    assert_eq!(was["objects"], now["objects"]);
    assert!(now.get("features").is_none());
}
