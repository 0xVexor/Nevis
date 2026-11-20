//! The web client's view of `nevis-core`. Everything crosses the boundary as a JSON string or bytes, so the TypeScript
//! side owns all I/O and the core owns every decision and merge (one implementation, shared with the desktop app).
//! The logic lives in `nevis_core::api`; these are one-line wrappers that turn its errors into JS exceptions.

use nevis_core::api;
use wasm_bindgen::prelude::*;

fn js<T>(r: Result<T, String>) -> Result<T, JsError> {
    r.map_err(|e| JsError::new(&e))
}

/// The merge of a kv file two devices changed; `undefined` when the path has no merge.
#[wasm_bindgen]
pub fn merge_kv(path: &str, local: &[u8], remote: &[u8]) -> Option<Vec<u8>> {
    api::merge_kv(path, local, remote)
}

/// A new page state and the page JSON to store, or `undefined` when the page cannot be a state. Returned as
/// `[blob, json]` in a JS array.
#[wasm_bindgen]
pub fn page_state_migrate(page_id: &str, page: &str) -> Result<Option<js_sys::Array>, JsError> {
    Ok(js(api::page_state_migrate(page_id, page))?.map(|(blob, json)| {
        let out = js_sys::Array::new();
        out.push(&js_sys::Uint8Array::from(blob.as_slice()));
        out.push(&JsValue::from_str(&json));
        out
    }))
}

/// Lower-case hex MD5 of some bytes.
#[wasm_bindgen]
pub fn md5_hex(bytes: &[u8]) -> String {
    api::md5_hex(bytes)
}

/// The bytes the sync stores for a JSON file.
#[wasm_bindgen]
pub fn canonical_json(text: &str) -> Result<Vec<u8>, JsError> {
    js(api::canonical_json(text))
}

/// `{local, remote, base, unknown, resurrected}` (JSON) -> `[{"action": "upload", "path": "..."}, ...]`.
#[wasm_bindgen]
pub fn sync_plan(input: &str) -> Result<String, JsError> {
    js(api::sync_plan(input))
}

/// Block-by-block three-way merge of a page; the result JSON, or `undefined` when the old rule must decide.
#[wasm_bindgen]
pub fn merge_page_blocks(base: &str, local: &str, remote: &str) -> Result<Option<String>, JsError> {
    js(api::merge_page_blocks(base, local, remote))
}

/// `{"merged": record, "losers": [record, ...]}`.
#[wasm_bindgen]
pub fn merge_db_records(a: &str, b: &str) -> Result<String, JsError> {
    js(api::merge_db_records(a, b))
}

/// `{"merged": page, "losers": [page, ...]}`.
#[wasm_bindgen]
pub fn merge_db_pages(a: &str, b: &str) -> Result<String, JsError> {
    js(api::merge_db_pages(a, b))
}

/// A new page state (NVPS blob) from a page JSON.
#[wasm_bindgen]
pub fn page_state_from_page(page_id: &str, page: &str) -> Result<Vec<u8>, JsError> {
    js(api::page_state_from_page(page_id, page))
}

/// The page JSON a state projects to.
#[wasm_bindgen]
pub fn page_state_project(blob: &[u8]) -> Result<String, JsError> {
    js(api::page_state_project(blob))
}

/// Applies the change `from` -> `to` (page JSON) to a state and returns the new blob.
#[wasm_bindgen]
pub fn page_state_ingest(blob: &[u8], from: &str, to: &str) -> Result<Vec<u8>, JsError> {
    js(api::page_state_ingest(blob, from, to))
}

/// Merges two states of one page; the same result for either order.
#[wasm_bindgen]
pub fn page_state_merge(local: &[u8], remote: &[u8]) -> Result<Vec<u8>, JsError> {
    js(api::page_state_merge(local, remote))
}

#[wasm_bindgen]
pub fn page_state_same_genesis(a: &[u8], b: &[u8]) -> bool {
    api::page_state_same_genesis(a, b)
}

/// Checks that a blob is a well-formed state of `page_id` (errors as `PAGE_STATE:...`).
#[wasm_bindgen]
pub fn page_state_check(page_id: &str, blob: &[u8]) -> Result<(), JsError> {
    js(api::page_state_check(page_id, blob))
}
