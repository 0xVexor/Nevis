#!/usr/bin/env bash
# The Rust desktop engine and the web engine on one vault of one real server: scripts/cross-device-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
(cd ../../server && go build -o "$out/nevis-server" ./cmd/nevis-server)
scripts/build-wasm.sh node
NEVIS_SERVER_BIN="$out/nevis-server" NEVIS_TAURI_DIR="$PWD/src-tauri" node --import ./tests/register.mjs --test tests/integration/crossdevice.test.mjs
