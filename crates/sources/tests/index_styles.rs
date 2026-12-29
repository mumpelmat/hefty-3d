//! `styles`: the styles of a source, beside `items`, so that a reader that
//! knows none passes over them and still reads the rest.
mod common;
use common::*;
use serde_json::{Value, json};
use sources::{Category, IndexHeader, LocalItem, LocalMeta, build_index, parse_index};

fn style(n: u32) -> Value {
    let mut v = item(n);
    v["category"] = json!("Styles");
    v["path"] = json!(format!("Styles/style-{n}.hew"));
    v
}

fn with_styles(styles: Value) -> Value {
    with_top(|v| v["styles"] = styles)
}

#[test]
fn styles_are_read_beside_the_items() {
    let idx = parse(&with_styles(json!([style(2), style(3)]))).unwrap();
    assert_eq!(idx.items.len(), 1);
    assert_eq!(idx.styles.len(), 2);
    assert!(idx.styles.iter().all(|s| s.category == Category::Styles));
    let ids: Vec<_> = idx.entries().map(|e| e.id.clone()).collect();
    assert_eq!(ids, [uuid(1), uuid(2), uuid(3)]);
}

#[test]
fn an_index_without_styles_reads_and_writes_as_before() {
    let idx = parse(&index(vec![item(1)])).unwrap();
    assert!(idx.styles.is_empty());
    let out = serde_json::to_value(&idx).unwrap();
    assert!(out.get("styles").is_none());
    assert!(parse(&with_styles(Value::Null)).unwrap().styles.is_empty());
}

#[test]
fn a_style_never_stands_among_the_items() {
    let (_, at) = assert_invalid(parse(&index(vec![item(1), style(2)])));
    assert_eq!(at, Some(1));
}

#[test]
fn an_entry_of_styles_must_be_a_style() {
    let (_, at) = assert_invalid(parse(&with_styles(json!([style(2), item(3)]))));
    assert_eq!(at, Some(2), "positions count on from the items");
}

#[test]
fn styles_that_is_no_array_is_refused() {
    assert_header_invalid(&with_styles(json!({})));
}

#[test]
fn ids_and_paths_are_used_once_across_both() {
    let mut same_id = style(2);
    same_id["id"] = json!(uuid(1));
    assert_eq!(
        assert_invalid(parse(&with_styles(json!([same_id])))).1,
        Some(1)
    );
    let mut same_path = style(2);
    same_path["path"] = json!("Components/item-1.hew");
    assert_eq!(
        assert_invalid(parse(&with_styles(json!([same_path])))).1,
        Some(1)
    );
}

#[test]
fn build_index_lists_styles_apart_and_round_trips() {
    let local = |n: u32, path: &str, category| LocalItem {
        path: path.into(),
        bytes: vec![1, 2, 3],
        meta: LocalMeta {
            id: Some(uuid(n)),
            name: Some(format!("Item {n}")),
            category: Some(category),
            keywords: vec![],
            collection: None,
        },
    };
    let idx = build_index(
        &[
            local(3, "Styles/b.hew", Category::Styles),
            local(1, "Models/z.hew", Category::Models),
            local(2, "Styles/a.hew", Category::Styles),
        ],
        IndexHeader {
            name: "Shop".into(),
            ..Default::default()
        },
    );
    let paths = |v: &[sources::IndexItem]| v.iter().map(|e| e.path.clone()).collect::<Vec<_>>();
    assert_eq!(paths(&idx.items), ["Models/z.hew"]);
    assert_eq!(paths(&idx.styles), ["Styles/a.hew", "Styles/b.hew"]);
    assert_eq!(
        parse_index(&serde_json::to_vec(&idx).unwrap()).unwrap(),
        idx
    );
}
