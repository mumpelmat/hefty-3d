//! Builds a figure a new model starts with from the file it was drawn in:
//! `start_figure <in.hew> <out.hew> <name> <tones> [x y]`.
//!
//! Colors that hardly differ become one, until at most `tones` are left, so
//! the figure does not fill a new model's palette. The component always faces
//! the camera and stands at `x y`. The view settings, history and document
//! id of the source stay behind; its camera is one a new model never takes.

use kernel::{Document, FaceMaterial, MaterialScope, Point3, Transform, Vec3};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [input, output, name, tones, at @ ..] = args.as_slice() else {
        panic!("start_figure <in.hew> <out.hew> <name> <tones> [x y]");
    };
    let tones: usize = tones.parse().expect("a number of tones");
    let at: Vec<f64> = at.iter().map(|a| a.parse().expect("a place")).collect();
    let mut doc = Document::load(&std::fs::read(input).expect("reads")).expect("opens");

    // The two nearest colors merge into the one on more faces, over and over.
    loop {
        let ids = doc.material_ids();
        if ids.len() <= tones {
            break;
        }
        let color = |id| doc.material(id).expect("live").color;
        let distance = |a, b| {
            let (a, b) = (color(a), color(b));
            let d = |x: u8, y: u8| (i32::from(x) - i32::from(y)).pow(2);
            d(a.r, b.r) + d(a.g, b.g) + d(a.b, b.b)
        };
        let (_, a, b) = ids
            .iter()
            .enumerate()
            .flat_map(|(i, &a)| ids[i + 1..].iter().map(move |&b| (a, b)))
            .map(|(a, b)| (distance(a, b), a, b))
            .min_by_key(|m| m.0)
            .expect("two materials");
        let (keep, go) = if doc.material_usage(a) >= doc.material_usage(b) {
            (a, b)
        } else {
            (b, a)
        };
        let some: fn(_) -> FaceMaterial = Some;
        doc.replace_material(MaterialScope::Document, some(go), some(keep))
            .expect("replaces");
        doc.delete_material(go).expect("deletes");
    }
    for (i, id) in doc.material_ids().into_iter().enumerate() {
        doc.set_material_name(id, format!("{name} {}", i + 1))
            .expect("renames");
    }

    let def = doc.component_ids()[0];
    doc.set_component_name(def, Some(name.clone()))
        .expect("names");
    doc.set_component_faces_camera(def, true).expect("faces");
    let instance = doc.instance_ids()[0];
    if let [x, y] = at[..] {
        let to = Transform::translation(Vec3::new(x, y, 0.0));
        doc.transform_instance(instance, &to).expect("moves");
    }
    let pose = doc.instance_pose(instance).expect("placed");
    let (mut lo, mut hi) = ([f64::MAX; 3], [f64::MIN; 3]);
    for (o, local) in doc.expanded_def_placements(def) {
        for v in doc.object(o).expect("live").vertices().values() {
            let p: Point3 = local.then(&pose).apply_point(v.position);
            for (i, c) in [p.x, p.y, p.z].into_iter().enumerate() {
                (lo[i], hi[i]) = (lo[i].min(c), hi[i].max(c));
            }
        }
    }
    println!("{} colors, {lo:?} to {hi:?}", doc.material_ids().len());
    doc.set_view_style(None);
    doc.forget_history().expect("no session is open");
    std::fs::write(output, doc.save_for_persistence_without_document_id()).expect("writes");
}
