//! Nevis core: the parts of sync that decide and merge but never touch the disk, the network or the OS.
//!
//! The desktop app links this crate directly; the web client compiles the same code to WASM. Two devices must reach
//! byte-identical merge results (ADR-0004), so there is exactly one implementation. Keep this crate free of fs, tokio,
//! rusqlite, tauri and reqwest, and keep it buildable for `wasm32-unknown-unknown`.

pub mod api;
pub mod blockmerge;
pub mod db_merge;
pub mod kv_merge;
#[cfg(test)]
mod parity;
pub mod page_state;
pub mod plan;

pub type Res<T> = Result<T, String>;

pub fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Page, vault and record ids: ASCII letters, digits, `-` and `_`, at most 80 bytes.
pub fn is_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn check_id(s: &str) -> Res<&str> {
    if is_id(s) { Ok(s) } else { Err(format!("bad id: {s}")) }
}

/// The bytes synced for a JSON file: pretty-printed, so every device writes the same bytes.
pub fn canonical(v: &serde_json::Value) -> Res<Vec<u8>> {
    serde_json::to_vec_pretty(v).map_err(err)
}
