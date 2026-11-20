#!/usr/bin/env bash
# yrs (Rust page_state.rs) <-> yjs + @tiptap/y-tiptap compatibility. Go/no-go check for the web client.
#   Rust writes pages -> Node reads them with the real TipTap schema and edits them -> Rust reads the edits back
#   -> Node compares. Run from spike/tiptap: scripts/yjs-compat.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export NEVIS_YJS_FIXTURES="${NEVIS_YJS_FIXTURES:-$(mktemp -d)}"
rm -rf "$NEVIS_YJS_FIXTURES"/*
node_test() { node --import ./tests/register.mjs --test tests/integration/yjs-compat.test.mjs; }
(cd src-tauri && cargo test -p nevis-core page_state::tests::export_yjs_fixtures -- --ignored)
node_test
(cd src-tauri && cargo test -p nevis-core page_state::tests::import_yjs_edits -- --ignored)
(cd src-tauri && cargo test -p nevis-core page_state::tests::merge_with_js -- --ignored)
NEVIS_YJS_PHASE=verify node_test
