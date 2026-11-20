//! Pins the WASM build to the native one. `export_parity_cases` (ignored; run by scripts/core-parity.sh) calls every
//! function of `api` natively on a set of inputs and writes the inputs with the answers (for functions whose bytes are not deterministic, the page they yield); tests/core-wasm.test.mjs calls the
//! WASM build on the same inputs and expects identical answers. Byte arguments and results are hex strings.

use crate::api;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn s(v: &Value) -> Value {
    json!({ "s": v.to_string() })
}
fn b(bytes: &[u8]) -> Value {
    json!({ "b": hex(bytes) })
}

fn out<T: ToString>(r: Result<T, String>) -> Value {
    match r {
        Ok(v) => json!({ "ok": v.to_string() }),
        Err(e) => json!({ "err": e }),
    }
}

fn block(id: &str, text: &str) -> Value {
    json!({ "type": "paragraph", "attrs": { "blockId": id }, "content": [{ "type": "text", "text": text }] })
}
fn page(title: &str, blocks: &[(&str, &str)], at: i64) -> Value {
    let kids: Vec<Value> = blocks.iter().map(|(id, t)| block(id, t)).collect();
    json!({ "id": "p", "title": title, "icon": "", "content": { "type": "doc", "content": kids }, "updatedAt": at, "deletedAt": null })
}
fn db_page(rev: i64, at: i64, cells: Value, title: &str) -> Value {
    json!({ "id": "p1", "title": title, "updatedAt": at, "recordMeta": { "format": 1, "revision": rev, "lastOperationId": format!("op{rev}") },
        "database": { "format": 1, "sourceId": "s", "revision": rev, "cells": cells, "allocatedIds": {} } })
}
fn cell(v: i64, counter: i64, dev: &str) -> Value {
    json!({ "value": { "kind": "number", "value": v }, "stamp": { "counter": counter, "deviceId": dev, "opId": "x" } })
}

const PID: &str = "11111111-1111-4111-8111-111111111111";
fn bid(n: u32) -> String {
    format!("00000000-0000-4000-8000-{n:012}")
}
fn pm_page(texts: &[&str]) -> Value {
    let kids: Vec<Value> = texts.iter().enumerate().map(|(i, t)| json!({ "type": "paragraph", "attrs": { "blockId": bid(i as u32 + 1), "textAlign": null }, "content": [{ "type": "text", "text": t }] })).collect();
    json!({ "id": PID, "title": "T", "updatedAt": 100, "deletedAt": null, "content": { "type": "doc", "attrs": { "blockIdentityVersion": 1 }, "content": kids } })
}

/// Random block ids (`blockId` made unique by the migration) are replaced by a marker, so two runs compare equal.
fn strip_ids(v: &mut Value) {
    match v {
        Value::Object(o) => {
            if let Some(Value::String(id)) = o.get_mut("blockId") {
                *id = if id.starts_with("b1_") { "<legacy>".into() } else { "<id>".into() };
            }
            o.values_mut().for_each(strip_ids);
        }
        Value::Array(a) => a.iter_mut().for_each(strip_ids),
        _ => {}
    }
}

fn cases() -> Vec<Value> {
    let mut c: Vec<Value> = vec![];
    let mut add = |f: &str, args: Vec<Value>, result: Value| c.push(json!({ "fn": f, "args": args, "expected": result }));

    // sync_plan: one input that produces every action
    let l = |md5: &str| json!({ "md5": md5, "size": 1, "mtime": 0 });
    let r = |id: &str, md5: &str| json!({ "id": id, "path": id, "md5": md5, "modified_ms": 0 });
    let e = |base: &str, seen: &[&str]| json!({ "base": base, "remote_id": "", "seen": seen });
    let plan = json!({
        "local":  { "a-new": l("m1"), "b-same": l("m2"), "c-remote-edit": l("m3"), "d-local-edit": l("m5"), "e-both": l("m7"), "f-revert": l("m9"), "g-deleted-there": l("m10"), "h-held": l("m11"), "unreadable": l("m12") },
        "remote": { "b-same": r("b", "m2"), "c-remote-edit": r("c", "m4"), "d-local-edit": r("d", "m3"), "e-both": r("e", "m8"), "f-revert": r("f", "m10x"), "i-deleted-here": r("i", "m13"), "j-new-there": r("j", "m14"), "unreadable": r("u", "m15") },
        "base":   { "c-remote-edit": e("m3", &[]), "d-local-edit": e("m3", &[]), "e-both": e("m6", &[]), "f-revert": e("m10x", &["m8x", "m9", "m10x"]), "g-deleted-there": e("m10", &[]), "i-deleted-here": e("m13", &[]), "k-gone": e("m16", &[]) },
        "unknown": ["unreadable"], "resurrected": ["h-held"]
    });
    add("sync_plan", vec![s(&plan)], out(api::sync_plan(&plan.to_string())));
    add("sync_plan", vec![s(&json!({ "local": {}, "remote": {} }))], out(api::sync_plan(r#"{"local":{},"remote":{}}"#)));
    add("sync_plan", vec![s(&json!("not an object"))], out(api::sync_plan("\"not an object\"")));

    // content hash and the serializer of synced JSON files (key order and layout must be the same everywhere)
    add("md5_hex", vec![b(b"")], json!({ "ok": api::md5_hex(b"") }));
    add("md5_hex", vec![b("سلام".as_bytes())], json!({ "ok": api::md5_hex("سلام".as_bytes()) }));
    for text in [r#"{"b":1,"a":{"z":[1,2,{"y":null,"x":"é"}],"c":1.5},"n":10}"#, "[]", "null", r#"{"title":"سلام 😀","n":1e3,"i":12345678901234}"#, "{bad"] {
        add("canonical_json", vec![json!({ "s": text })], out(api::canonical_json(text).map(|v| hex(&v))));
    }

    // kv merges (flashcard schedules and review counters must not be lost) and the page -> state decision
    let srs_a = r#"{"c1":{"last":10,"reps":2,"due":5},"c2":{"last":3,"reps":1,"due":9}}"#;
    let srs_b = r#"{"c1":{"last":12,"reps":3,"due":8},"c3":{"last":1,"reps":1,"due":2}}"#;
    let log_a = r#"{"2026-11-01":{"dA":3},"2026-11-02":{"dA":1}}"#;
    let log_b = r#"{"2026-11-01":{"dA":2,"dB":4}}"#;
    for (path, x, y) in [("kv/srs.json", srs_a, srs_b), ("kv/srs.json", srs_b, srs_a), ("kv/reviewlog.json", log_a, log_b), ("kv/settings.json", srs_a, srs_b), ("kv/srs.json", "{bad", srs_b)] {
        let got = api::merge_kv(path, x.as_bytes(), y.as_bytes()).map(|v| hex(&v)).unwrap_or_else(|| "null".into());
        add("merge_kv", vec![json!({ "s": path }), b(x.as_bytes()), b(y.as_bytes())], json!({ "ok": got }));
    }
    let legacy = json!({ "id": PID, "title": "L", "updatedAt": 1, "deletedAt": null, "content": { "type": "doc", "content": [
        { "type": "paragraph", "attrs": { "blockId": "b1_0" }, "content": [{ "type": "text", "text": "قدیمی" }] },
        { "type": "paragraph", "attrs": { "blockId": "b1_1" } }, { "type": "paragraph" } ] } });
    let dbpage = json!({ "id": PID, "title": "T", "content": { "type": "doc" }, "database": { "format": 1 } });
    let folder = json!({ "id": PID, "title": "F", "kind": "folder", "content": { "type": "doc" } });
    for pg in [&legacy, &pm_page(&["a", "b"]), &dbpage, &folder, &json!({ "id": PID, "content": "welcome" })] {
        let r = api::page_state_migrate(PID, &pg.to_string()).unwrap();
        // block ids made unique are random, so only the shape is pinned here: whether it migrates, and the page's other fields
        let shown = r.map(|(blob, j)| { assert_eq!(api::page_state_project(&blob).unwrap(), j); let mut v: Value = serde_json::from_str(&j).unwrap(); strip_ids(&mut v); v.to_string() }).unwrap_or_else(|| "null".into());
        add("page_state_migrate", vec![json!({ "s": PID }), s(pg)], json!({ "migrate_shape": shown }));
    }

    // merge_page_blocks
    let base = page("T", &[("a", "one"), ("b", "two")], 1);
    let (x, y) = (page("T", &[("a", "ONE"), ("b", "two")], 2), page("T", &[("a", "one"), ("b", "TWO")], 3));
    let clash = page("T", &[("a", "other"), ("b", "two")], 3);
    for (name, bs, lo, re) in [("different blocks", &base, &x, &y), ("swapped", &base, &y, &x), ("same block", &base, &x, &clash), ("no change", &base, &base, &base)] {
        let _ = name;
        add("merge_page_blocks", vec![s(bs), s(lo), s(re)], out(api::merge_page_blocks(&bs.to_string(), &lo.to_string(), &re.to_string()).map(|o| o.unwrap_or_else(|| "null".into()))));
    }

    // database merges
    let (a, bb) = (db_page(3, 100, json!({ "cost": cell(10, 3, "D1") }), "T1"), db_page(3, 90, json!({ "notes": cell(7, 3, "D2") }), "T1"));
    let (c1, c2) = (db_page(2, 10, json!({ "cost": cell(1, 5, "D1") }), "a"), db_page(2, 20, json!({ "cost": cell(2, 5, "D2") }), "b"));
    for (x, y) in [(&a, &bb), (&bb, &a), (&c1, &c2), (&c2, &c1)] {
        add("merge_db_pages", vec![s(x), s(y)], out(api::merge_db_pages(&x.to_string(), &y.to_string())));
    }
    let ra = json!({ "id": "v", "revision": 4, "updatedAt": 5, "lastOperationId": "a", "name": "A", "deletedAt": null });
    let rb = json!({ "id": "v", "revision": 3, "updatedAt": 9, "lastOperationId": "b", "name": "B", "deletedAt": 7 });
    for (x, y) in [(&ra, &rb), (&rb, &ra)] {
        add("merge_db_records", vec![s(x), s(y)], out(api::merge_db_records(&x.to_string(), &y.to_string())));
    }

    // page state: a base, two devices that edit different blocks, and the error paths
    let base_page = pm_page(&["alpha", "beta", "سلام"]);
    let blob = api::page_state_from_page(PID, &base_page.to_string()).unwrap();
    let edited_a = pm_page(&["alpha!", "beta", "سلام"]);
    let edited_b = pm_page(&["alpha", "beta", "سلام دنیا"]);
    let ba = api::page_state_ingest(&blob, &base_page.to_string(), &edited_a.to_string()).unwrap();
    let bb2 = api::page_state_ingest(&blob, &base_page.to_string(), &edited_b.to_string()).unwrap();
    let other = api::page_state_from_page(PID, &base_page.to_string()).unwrap(); // different genesis
    add("page_state_project", vec![b(&blob)], out(api::page_state_project(&blob)));
    add("page_state_project", vec![b(&ba)], out(api::page_state_project(&ba)));
    add("page_state_project", vec![b(b"junk")], out(api::page_state_project(b"junk")));
    // ingest writes under a fresh random Yjs client id, so its bytes differ run to run: the page it yields is compared instead
    let ingested = api::page_state_ingest(&blob, &base_page.to_string(), &edited_a.to_string());
    let shown = ingested.as_ref().map(|v| api::page_state_project(v).unwrap()).map_err(|e| e.clone());
    add("page_state_ingest", vec![b(&blob), s(&base_page), s(&edited_a)], json!({ "project": out(shown) }));
    add("page_state_merge", vec![b(&ba), b(&bb2)], out(api::page_state_merge(&ba, &bb2).map(|v| hex(&v))));
    add("page_state_merge", vec![b(&bb2), b(&ba)], out(api::page_state_merge(&bb2, &ba).map(|v| hex(&v))));
    add("page_state_merge", vec![b(&ba), b(&other)], out(api::page_state_merge(&ba, &other).map(|v| hex(&v))));
    add("page_state_same_genesis", vec![b(&ba), b(&bb2)], json!({ "ok": api::page_state_same_genesis(&ba, &bb2).to_string() }));
    add("page_state_same_genesis", vec![b(&ba), b(&other)], json!({ "ok": api::page_state_same_genesis(&ba, &other).to_string() }));
    add("page_state_check", vec![json!({ "s": PID }), b(&blob)], out(api::page_state_check(PID, &blob).map(|_| "null".to_string())));
    add("page_state_check", vec![json!({ "s": "22222222-2222-4222-8222-222222222222" }), b(&blob)], out(api::page_state_check("22222222-2222-4222-8222-222222222222", &blob).map(|_| "null".to_string())));
    c
}

#[test]
#[ignore]
fn export_parity_cases() {
    let dir = PathBuf::from(std::env::var("NEVIS_PARITY_DIR").expect("set NEVIS_PARITY_DIR"));
    fs::create_dir_all(&dir).unwrap();
    let c = cases();
    assert!(c.len() > 20);
    fs::write(dir.join("parity.json"), Value::Array(c).to_string()).unwrap();
}
