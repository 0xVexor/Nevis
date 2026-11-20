#!/usr/bin/env bash
# Builds the Go server and the WASM core, then runs the web sync engine against the real server: scripts/websync-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
(cd ../../server && go build -o "$out/nevis-server" ./cmd/nevis-server)
scripts/build-wasm.sh node
node --import ./tests/register.mjs --test tests/integration/idbstore.test.mjs
NEVIS_SERVER_BIN="$out/nevis-server" node --import ./tests/register.mjs --test tests/integration/websync.test.mjs
