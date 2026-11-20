#!/usr/bin/env bash
# The WASM build must answer exactly like the native core. Run from spike/tiptap: scripts/core-parity.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export NEVIS_PARITY_DIR="${NEVIS_PARITY_DIR:-$(mktemp -d)}"
scripts/build-wasm.sh node
(cd src-tauri && cargo test -p nevis-core export_parity_cases -- --ignored)
node --test tests/integration/core-wasm.test.mjs
