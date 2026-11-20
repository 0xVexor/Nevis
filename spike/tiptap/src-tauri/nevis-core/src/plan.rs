//! The sync decision table: given what each side has now and what the last sync recorded, what to do with every path.
//! Pure on purpose (no disk, no network): the desktop engine and the web client call this same function.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, Deserialize)]
pub struct RemoteFile {
    pub id: String,
    pub path: String,
    pub md5: String,
    pub modified_ms: i64,
}


/// What the previous sync left behind, per path. Stored next to the app (per device), never in the vault.
#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Entry {
    pub base: String, // md5 both sides had after the last sync
    pub remote_id: String,
    #[serde(default)]
    pub size: u64, // with `mtime` and `md5`: cache of the local hash so unchanged files are not read again
    #[serde(default)]
    pub mtime: u128,
    #[serde(default)]
    pub md5: String,
    /// The last few contents (md5, oldest first, ending with `base`) this device has synced for the path. A local file
    /// that equals an earlier one while the cloud still holds `base` is a restore of old bytes, not an edit.
    #[serde(default)]
    pub seen: Vec<String>,
    /// When the cache above was taken (ns since the epoch). A file system stamps mtime with a coarse clock, so an edit
    /// made in the same tick as the one we hashed keeps the same size and mtime: the cache only counts when it was
    /// taken at least RACY_NS after the mtime ("racy timestamps"). Older state files have 0: hashed again once.
    #[serde(default)]
    pub cached_at: u128,
    /// `updatedAt` inside the page that was recorded as `base` (`pages/<id>.json` only), valid while `updated_of == base`.
    /// A local page whose own `updatedAt` is older than this is an older copy that was put back, however new its file is.
    #[serde(default)]
    pub base_updated: i64,
    #[serde(default)]
    pub updated_of: String,
}


#[derive(Clone, Debug, Deserialize)]
pub struct Local {
    pub md5: String,
    pub size: u64,
    pub mtime: u128,
}

#[derive(Debug, PartialEq)]
pub enum Action {
    Upload(String),
    Download(String),
    DeleteLocal(String),
    DeleteRemote(String),
    /// both sides already have the same content
    Record(String),
    /// both sides changed since the last sync
    Conflict(String),
    Forget(String),
}

/// Pure decision table; see the module comment. Paths in `unknown` (could not be read right now) are left alone.
/// `resurrected`: local files without a `base` that the remote has deleted (see `SyncState::resurrect_held`): not new, so not uploaded.
pub fn plan(local: &BTreeMap<String, Local>, remote: &BTreeMap<String, RemoteFile>, base: &BTreeMap<String, Entry>, unknown: &BTreeSet<String>, resurrected: &BTreeSet<String>) -> Vec<Action> {
    let mut paths: Vec<&String> = local.keys().chain(remote.keys()).chain(base.keys()).collect();
    paths.sort();
    paths.dedup();
    let mut out = vec![];
    for p in paths {
        if unknown.contains(p) {
            continue; // a file we cannot see is neither deleted nor changed
        }
        let (l, r, b) = (local.get(p), remote.get(p), base.get(p).map(|e| e.base.as_str()));
        let p = p.clone();
        match (l, r) {
            (Some(l), Some(r)) => {
                if l.md5 == r.md5 {
                    if b != Some(l.md5.as_str()) {
                        out.push(Action::Record(p));
                    }
                } else if b == Some(l.md5.as_str()) {
                    out.push(Action::Download(p)); // only the remote changed
                } else if b == Some(r.md5.as_str()) {
                    // only we changed, unless the file went back to an earlier synced content (an older copy of the folder
                    // was restored over it): then it is no edit, and the conflict rules decide so that the newer remote is not overwritten
                    out.push(if is_revert(&l.md5, base.get(&p)) { Action::Conflict(p) } else { Action::Upload(p) });
                } else {
                    out.push(Action::Conflict(p));
                }
            }
            (Some(l), None) => match b {
                Some(b) if b == l.md5 => out.push(Action::DeleteLocal(p)), // deleted elsewhere, untouched here
                None if resurrected.contains(&p) => out.push(Action::DeleteLocal(p)), // deleted elsewhere while we had no bookkeeping: held, never re-uploaded
                _ => out.push(Action::Upload(p)),                          // new here, or edited here after the remote delete
            },
            (None, Some(r)) => match b {
                Some(b) if b == r.md5 => out.push(Action::DeleteRemote(p)), // deleted here, untouched elsewhere
                _ => out.push(Action::Download(p)),
            },
            (None, None) => out.push(Action::Forget(p)),
        }
    }
    out
}

/// The file differs from what the last sync recorded but equals a content this device synced before: not an edit, a restore of old bytes.
pub fn is_revert(md5: &str, entry: Option<&Entry>) -> bool {
    entry.is_some_and(|e| md5 != e.base && e.seen.iter().any(|m| m == md5))
}

/// `pages/<uuid>.json`, the only paths whose content says when it was edited.
pub fn is_page_json(p: &str) -> bool {
    p.strip_prefix("pages/").and_then(|f| f.strip_suffix(".json")).is_some_and(|id| crate::check_id(id).is_ok())
}

