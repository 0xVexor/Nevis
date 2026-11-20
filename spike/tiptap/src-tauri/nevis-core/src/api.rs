//! The JSON-and-bytes surface of the core: what the web client calls through WASM. Plain Rust (no wasm_bindgen), so the
//! same functions run natively in the parity test that pins the WASM build to the desktop behaviour.

use crate::page_state::{self, State};
use crate::plan::{self, Action, Entry, Local, RemoteFile};
use crate::{blockmerge, db_merge, err, Res};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// Lower-case hex MD5 of some bytes: the content hash the server and the sync bookkeeping use.
pub fn md5_hex(bytes: &[u8]) -> String {
    use md5::{Digest, Md5};
    Md5::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// The bytes the sync stores for a JSON file (same as `canonical`): parsed and pretty-printed with the keys in the
/// order serde_json keeps them, so every device writes the same bytes for the same content.
pub fn canonical_json(text: &str) -> Res<Vec<u8>> {
    crate::canonical(&parse(text)?)
}

fn parse(s: &str) -> Res<Value> {
    serde_json::from_str(s).map_err(err)
}

#[derive(Deserialize)]
struct PlanInput {
    local: BTreeMap<String, Local>,
    remote: BTreeMap<String, RemoteFile>,
    #[serde(default)]
    base: BTreeMap<String, Entry>,
    #[serde(default)]
    unknown: BTreeSet<String>,
    #[serde(default)]
    resurrected: BTreeSet<String>,
}

/// `{local, remote, base, unknown, resurrected}` (JSON) -> `[{"action": "upload", "path": "..."}, ...]`.
pub fn sync_plan(input: &str) -> Res<String> {
    let i: PlanInput = serde_json::from_str(input).map_err(err)?;
    let out: Vec<Value> = plan::plan(&i.local, &i.remote, &i.base, &i.unknown, &i.resurrected)
        .into_iter()
        .map(|a| {
            let (name, path) = match a {
                Action::Upload(p) => ("upload", p),
                Action::Download(p) => ("download", p),
                Action::DeleteLocal(p) => ("delete_local", p),
                Action::DeleteRemote(p) => ("delete_remote", p),
                Action::Record(p) => ("record", p),
                Action::Conflict(p) => ("conflict", p),
                Action::Forget(p) => ("forget", p),
            };
            json!({ "action": name, "path": path })
        })
        .collect();
    Ok(Value::Array(out).to_string())
}

/// Block-by-block three-way merge of a page; the result JSON, or `None` when the old rule must decide.
pub fn merge_page_blocks(base: &str, local: &str, remote: &str) -> Res<Option<String>> {
    Ok(blockmerge::merge_pages(&parse(base)?, &parse(local)?, &parse(remote)?).map(|v| v.to_string()))
}

/// `{"merged": record, "losers": [record, ...]}`.
pub fn merge_db_records(a: &str, b: &str) -> Res<String> {
    let (merged, losers) = db_merge::merge_records(&parse(a)?, &parse(b)?);
    Ok(json!({ "merged": merged, "losers": losers }).to_string())
}

/// `{"merged": page, "losers": [page, ...]}`: the cell-wise merge of two database pages.
pub fn merge_db_pages(a: &str, b: &str) -> Res<String> {
    let (merged, losers) = db_merge::merge_pages(&parse(a)?, &parse(b)?);
    Ok(json!({ "merged": merged, "losers": losers }).to_string())
}

/// A new page state (NVPS blob) from a page JSON. The genesis is random, so two calls give different blobs.
pub fn page_state_from_page(page_id: &str, page: &str) -> Res<Vec<u8>> {
    Ok(State::from_page(page_id, &parse(page)?)?.to_blob())
}

/// The page JSON a state projects to.
pub fn page_state_project(blob: &[u8]) -> Res<String> {
    Ok(State::from_blob(blob)?.project().to_string())
}

/// Applies the change `from` -> `to` (page JSON) to a state and returns the new blob.
pub fn page_state_ingest(blob: &[u8], from: &str, to: &str) -> Res<Vec<u8>> {
    let st = State::from_blob(blob)?;
    st.ingest(&parse(from)?, &parse(to)?)?;
    Ok(st.to_blob())
}

/// Merges two states of one page. Different pages or genesis are an error; the result is the same for either order.
pub fn page_state_merge(local: &[u8], remote: &[u8]) -> Res<Vec<u8>> {
    Ok(page_state::merge(local, remote)?.0)
}

pub fn page_state_same_genesis(a: &[u8], b: &[u8]) -> bool {
    page_state::same_genesis(a, b)
}

/// Checks that a blob is a well-formed state of `page_id` (errors as `PAGE_STATE:...`).
pub fn page_state_check(page_id: &str, blob: &[u8]) -> Res<()> {
    page_state::check_blob(page_id, blob).map(|_| ())
}
