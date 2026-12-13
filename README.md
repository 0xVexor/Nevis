# Nevis

Development flow: see [docs/GIT-FLOW.md](docs/GIT-FLOW.md). Open pull requests into `dev`.

A **local-first**, **RTL-first (Persian & English)** personal workspace for structured notes, databases, tasks, spaced-repetition flashcards, diagrams, voice notes, and AI agent integration (MCP) across **Web, macOS/Windows Desktop, and native iOS**, backed by a **single shared TypeScript CRDT & sync core** and a **self-hosted Go sync server**.

> [نسخهٔ فارسی معرفی](#معرفی-فارسی) · [Engineering Docs](docs/STATUS.md) · [Architecture Decisions (ADR)](docs/adr/) · [Self-Hosting Guide](docs/deploy.md) · [iOS Build Guide](apps/ios/README.md)

---

## Architecture Overview

Nevis is structured as a strict monorepo where domain logic, CRDT document schemas, binary sync framing, full-text search indexing, and editor primitives live once in `packages/*` and are executed across four runtimes without rewriting core sync or document logic:

```mermaid
flowchart TB
  subgraph Core["Shared TypeScript Domain & Sync Core (packages/*)"]
    Protocol["@nevis/protocol\nBinary Op/Snapshot/Event Frames & HLC"]
    Schema["@nevis/schema\nTipTap Schema & BlockIdentity (UUIDv7)"]
    Domain["@nevis/core\nSync Engine, Cards, Records, Clocks"]
    Editor["@nevis/editor\nTipTap Extensions, Tasks, Daily Note, Audio"]
    Support["@nevis/search · @nevis/bundle · @nevis/text-fa"]
  end

  subgraph Clients["Client Surfaces (apps/*)"]
    Web["apps/web\nReact 19 PWA + @nevis/store-idb"]
    Desktop["apps/desktop\nTauri 2 (macOS/Windows) + @nevis/store-tauri"]
    iOS["apps/ios\nSwiftUI UI + Embedded JS Engine (WKWebView) + @nevis/store-idb"]
  end

  subgraph Server["Self-Hosted Backend (server/)"]
    GoHTTP["Go HTTP Sync & Auth Server\nSQLite + Chunked Blob Store"]
    MCP["Remote OAuth / MCP Server\nEmbedded goja JS Runtime + Yjs"]
  end

  Core --> Web
  Core --> Desktop
  Core --> iOS
  Core --> MCP
  Web <-->|HTTPS Envelope Sync| GoHTTP
  Desktop <-->|HTTPS Envelope Sync| GoHTTP
  iOS <-->|Native Transport -> JS Engine| GoHTTP
```

### Core Reuse & Architectural Boundaries
- **Web & Desktop (`apps/web`, `apps/desktop`)**: Share the full React + TipTap application, swapping only the persistence adapter (`@nevis/store-idb` for IndexedDB vs `@nevis/store-tauri` for native SQLite/Keychain).
- **Native iOS (`apps/ios`)**: Keeps 23 native SwiftUI views (`Home`, `FilesScreen`, `TasksScreen`, `FlashcardsScreen`, `GraphScreen`, `SettingsScreen`) paired with [WorkspaceBridge.swift](apps/ios/Sources/WorkspaceBridge.swift) driving [apps/ios/Engine/workspace.js](apps/ios/Engine/workspace.js), which bundles `@nevis/core`, `@nevis/editor`, `@nevis/schema`, `@nevis/protocol`, and `@nevis/store-idb`.
- **Server & MCP (`server/`)**: Go HTTP server handles authentication, HLC-ordered encrypted/framed op logs, chunked binary blob uploads, SQLite persistence, and exposes an OAuth2-protected MCP endpoint (`/mcp`) that runs `@nevis/core` + `@nevis/protocol` + Yjs inside `goja` for Markdown and structured block/link tooling.
- **Automated Boundary Enforcement**: [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs) + `tools/depcheck` verify zero circular dependencies, prevent UI/device settings ([deviceSettings.ts](apps/web/src/deviceSettings.ts)) from importing `@nevis/core` or writing to the sync outbox, and enforce clean separation from legacy storage modules.

---

## Monorepo Layout

| Directory | Responsibility |
|---|---|
| `packages/protocol` | Binary envelope framing (`rec`, `yupd`, `evt`, `snap`), Base64URL encoding |
| `packages/schema` | Platform-neutral TipTap/ProseMirror node specs (`pageLink`, `layoutGroup`, `callout`, `toggle`, `mathBlock`, `mermaid`, `drawing`, `file`) and `BlockIdentity` UUIDv7 repair |
| `packages/core` | Offline-first `Client`, `Engine`, `TabCoordinator`, `DocHandle`, LWW field log folding, HLC clock repair, flashcard SM-2 scheduler, database records & views |
| `packages/editor` | Shared TipTap editor factory, syntax-highlighted code blocks, audio player, task & preview Yjs helpers (`docTasks`), Daily Note domain & templates |
| `packages/search` | Incremental normalized search index (Persian/Arabic + Latin) |
| `packages/bundle` | Lossless workspace export/import bundles and one-way Markdown mirror |
| `packages/store-idb` / `packages/store-tauri` | IndexedDB and Tauri SQLite persistence adapters implementing the shared store contract |
| `packages/text-fa` | Persian numeral, calendar (Jalali), and normalization utilities |
| `apps/web` | React PWA frontend with lazy-loaded secondary routes and Design System (`apps/web/src/ds`) |
| `apps/desktop` | Tauri 2 native wrapper for macOS and Windows (`nsis`) |
| `apps/ios` | SwiftUI iPhone app + WidgetKit extension + bundled JS workspace engine (`XcodeGen`) |
| `server` | Go HTTP sync server, SQLite store, chunked blob API, OAuth 2.1 + MCP server (`server/internal/api`, `server/internal/mcp`) |
| `tools/` | Convergence fuzz harness (`tools/converge`), architectural rule proof (`tools/depcheck`), benchmarks (`tools/bench`), log inspector (`tools/nevis-log`), UI parity checks (`tools/uiparity`) |
| `deploy/` | Docker release image, systemd/Caddy configs, backup and zero-downtime upgrade scripts |

---

## Verification & Quality Gates

```bash
# 1. Dependency boundaries (depcruise + non-vacuous proof) & full workspace TypeScript check
corepack pnpm check

# 2. Unit & CRDT convergence suites across all workspace packages
#    (includes 3-replica randomized convergence fuzzing, network cuts, clock skew repair, 50 MB blob resume)
corepack pnpm test

# 3. Go backend & MCP tests with race detector
corepack pnpm test:go

# 4. Playwright multi-browser E2E suite (requires Playwright browsers)
corepack pnpm --filter web exec playwright test --project=chromium
```

---

## Local Development

```bash
# Install workspace dependencies (Node >= 24, pnpm 12 via Corepack, Go 1.26)
corepack pnpm install

# Start Go sync server in dev mode (http://localhost:8787)
corepack pnpm dev:server

# Build web app or start desktop app in dev mode
corepack pnpm --filter web dev
corepack pnpm --filter @nevis/desktop tauri dev

# Build Linux server bundle (static Go binaries for amd64/arm64 + web dist)
bash deploy/build-release.sh
```

For native iOS (`XcodeGen` + `xcodebuild`), see [apps/ios/README.md](apps/ios/README.md).

---

## معرفی فارسی

**نِویس** یک فضای کاری **آفلاین‌فرست** و **راست‌به‌چپ‌محور (فارسی و انگلیسی)** برای یادداشت‌برداری ساختاریافته، پایگاه‌های داده، مدیریت کارها، مرور فلش‌کارت، دیاگرام و ضبط یادداشت صوتی است که روی **وب، دسکتاپ (مک و ویندوز)، آیفون** و **سرور شخصی Go + MCP** با یک هستهٔ مشترک همگام‌سازی (Yjs + HLC Log) اجرا می‌شود.

- [چشم‌انداز و محدودیت‌ها (`VISION.md`)](docs/VISION.md)
- [وضعیت پیاده‌سازی (`STATUS.md`)](docs/STATUS.md)
- [تصمیم‌های معماری (`docs/adr/`)](docs/adr/)
- [راهنمای استقرار روی سرور (`deploy.md`)](docs/deploy.md)
- [راهنمای ساخت نسخهٔ آیفون (`apps/ios/README.md`)](apps/ios/README.md)
