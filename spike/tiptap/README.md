# not — TipTap app

Notes app (Persian/RTL-first) built on React + Vite + TipTap. See the project README and `docs/` one level up.

```
npm install
npm run dev      # browser, http://127.0.0.1:5173 (data in IndexedDB)
npm run build
```

## Desktop app (Tauri)

Data is stored in a real SQLite file (`nevis.db`) and `files/` under the OS app-data folder
(`%APPDATA%\com.vexor.nevis` on Windows, `~/Library/Application Support/com.vexor.nevis` on macOS).

Prerequisites: Rust **MSVC** toolchain (`rustup default stable-x86_64-pc-windows-msvc`) and Visual Studio Build Tools
("Desktop development with C++") on Windows; Xcode Command Line Tools on macOS.

```
npm run tauri dev      # window with hot reload
npm run tauri build    # installers in src-tauri/target/release/bundle (nsis/*.exe, msi/*.msi, dmg/*.dmg)
```

A macOS installer can only be built on a Mac. Without one, push the repo to GitHub and run the
`Build installers` workflow (`.github/workflows/release.yml`): it builds both and attaches them to the run.


## Web build

The app also runs in a browser against the sync server (ADR-0007). The server serves it from its own origin:

```bash
npm run build:web                      # builds the WASM core (scripts/build-wasm.sh) and the app into dist/
WEB_DIR=$PWD/dist nevis-server         # from server/: see server/README.md (WEB_DIR, REGISTRATION, ...)
```

`build:wasm` needs `rustup target add wasm32-unknown-unknown` and a `wasm-bindgen` CLI of the version pinned in
`src-tauri/nevis-wasm/Cargo.toml` (`WASM_BINDGEN=/path/to/wasm-bindgen` if it is not on PATH).
The web build syncs workspaces whose pages are Yjs states (server `min_api` ≥ 2) and workspaces it creates itself.

Integration checks (they build the WASM core and the Go server first): `npm run test:integration`
(`scripts/yjs-compat.sh` yrs↔yjs, `scripts/core-parity.sh` WASM vs native, `scripts/websync-test.sh` two web devices vs the server).
