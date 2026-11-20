//! Page state on disk (`pages-state/<uuid>.bin`, the JSON projection and the pending edits). The state itself, its blob
//! format, `ingest` and `merge` are in the `nevis-core` crate (shared with the web client); this file only does the I/O.

use crate::vault::{err, write_atomic, Res};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
pub use nevis_core::page_state::*;

pub fn bin_rel(id: &str) -> String {
    format!("pages-state/{id}.bin")
}

pub fn bin_path(root: &Path, id: &str) -> PathBuf {
    root.join(bin_rel(id))
}

fn proj_path(root: &Path, id: &str) -> PathBuf {
    root.join(".nevis/page-state").join(format!("{id}.proj"))
}

pub fn pending_path(root: &Path, id: &str) -> PathBuf {
    root.join(".nevis/page-state/pending").join(format!("{id}.bin"))
}

fn json_path(root: &Path, id: &str) -> PathBuf {
    root.join("pages").join(format!("{id}.json"))
}

fn md5_hex(b: &[u8]) -> String {
    use md5::{Digest, Md5};
    Md5::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}

/// What the last projection looked like: the md5 of the JSON file and of the state file at that time.
fn read_proj(root: &Path, id: &str) -> Option<(String, String)> {
    let v: Value = serde_json::from_slice(&fs::read(proj_path(root, id)).ok()?).ok()?;
    Some((v["json"].as_str()?.to_string(), v["state"].as_str()?.to_string()))
}

fn write_proj(root: &Path, id: &str, json: &str, state: &str) -> Res<()> {
    write_atomic(&proj_path(root, id), json!({ "json": json, "state": state }).to_string().as_bytes())
}

/// Records that the JSON with this md5 is what the state `bin` was projected to (see `ingest_local_locked`).
pub fn mark_projection_locked(root: &Path, id: &str, json_md5: &str, bin: &[u8]) -> Res<()> {
    write_proj(root, id, json_md5, &md5_hex(bin))
}

pub fn has_state(root: &Path, id: &str) -> bool {
    bin_path(root, id).is_file()
}

pub fn read_state(root: &Path, id: &str) -> Res<Option<(State, Vec<u8>)>> {
    match fs::read(bin_path(root, id)) {
        Ok(b) => {
            check_blob(id, &b)?;
            Ok(Some((State::from_blob(&b)?, b)))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

/// The ids of all pages that have a state file here.
pub fn state_ids(root: &Path) -> Vec<String> {
    fs::read_dir(root.join("pages-state"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.strip_suffix(".bin").map(str::to_string))
        .filter(|id| uuid_bytes(id).is_some())
        .collect()
}

/// Writes the state's projection unless the file already says the same thing, and records it. Order of writes
/// everywhere: `.bin`, then the JSON, then `.proj` (a crash in between leaves a diff that ingests to nothing).
fn write_projection(root: &Path, id: &str, st: &State, bin: &[u8]) -> Res<()> {
    let proj = st.project();
    let path = json_path(root, id);
    let current = fs::read(&path).ok();
    let same = current.as_ref().and_then(|b| serde_json::from_slice::<Value>(b).ok()).is_some_and(|v| canon_page(&v) == canon_page(&proj));
    let bytes = if same { current.unwrap_or_default() } else { proj.to_string().into_bytes() };
    if !same {
        write_atomic(&path, &bytes)?;
    }
    write_proj(root, id, &md5_hex(&bytes), &md5_hex(bin))
}

/// Before a local writer replaces the JSON of a page that has a state: refuses what the state cannot take in
/// (a state of a newer client, content we cannot represent), so nothing is half done.
pub fn precheck_locked(root: &Path, id: &str, json: &Value) -> Res<()> {
    let Some((st, _)) = read_state(root, id)? else { return Ok(()) };
    if st.header.schema_rev > SCHEMA_REV {
        return Err("PAGE_STATE:upgrade_required".into());
    }
    if !migratable(json) {
        return Err("PAGE_STATE:not_representable".into());
    }
    Ok(())
}

/// Takes in what a local writer put into `pages/<id>.json` since the last projection. Returns true when the state changed.
pub fn ingest_local_locked(root: &Path, id: &str) -> Res<bool> {
    let Some((st, bin)) = read_state(root, id)? else { return Ok(false) };
    let path = json_path(root, id);
    let Ok(bytes) = fs::read(&path) else {
        // the projection is gone (removed by hand): make it again, unless the page was deleted
        if !crate::sync::snapshot::tombstones_at(root)?.contains(&format!("pages/{id}.json")) {
            write_projection(root, id, &st, &bin)?;
        }
        return Ok(false);
    };
    if read_proj(root, id) == Some((md5_hex(&bytes), md5_hex(&bin))) {
        return Ok(false);
    }
    let json: Value = serde_json::from_slice(&bytes).map_err(|_| "STORAGE:unreadable_page".to_string())?;
    let changed = match st.ingest(&st.project(), &json) {
        Ok(c) => c,
        // an edit that cannot be represented (or a state from a newer client) stays a plain file edit; never overwritten
        Err(e) if e.starts_with("PAGE_STATE:") => return Err(e),
        Err(e) => return Err(e),
    };
    if changed {
        let new_bin = st.to_blob();
        write_atomic(&bin_path(root, id), &new_bin)?;
        write_projection(root, id, &st, &new_bin)?;
    } else {
        write_proj(root, id, &md5_hex(&bytes), &md5_hex(&bin))?;
    }
    Ok(changed)
}

/// `ingest_local_locked` for every page that has a state; a page that cannot be ingested is reported, not fatal.
pub fn ingest_all_locked(root: &Path) -> Vec<String> {
    let mut errors = vec![];
    for id in state_ids(root) {
        if let Err(e) = ingest_local_locked(root, &id) {
            errors.push(format!("{id}: {e}"));
        }
    }
    errors
}

/// Makes `bytes` (already merged, header checked) the state of the page here and brings the JSON up to date.
/// Local JSON edits must have been ingested before (and merged into `bytes`).
pub fn install_locked(root: &Path, id: &str, bytes: &[u8]) -> Res<()> {
    check_blob(id, bytes)?;
    let st = State::from_blob(bytes)?;
    write_atomic(&bin_path(root, id), bytes)?;
    write_projection(root, id, &st, bytes)
}

/// Removes the state files of a deleted page.
pub fn remove_locked(root: &Path, id: &str) {
    for p in [bin_path(root, id), proj_path(root, id), pending_path(root, id)] {
        let _ = fs::remove_file(p);
    }
}
