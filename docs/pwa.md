# Installable Web App (PWA) & Web/PWA Separation Architecture

Nevis runs two independent presentation applications from a single origin and build pipeline while sharing 100% of its core storage, CRDT synchronization, authentication, search, and TipTap editor engine:

| Environment | Runtime (`html[data-app]`) | Application Root |
| --- | --- | --- |
| Desktop browser (any width) | `web` | `WebApp` (`WebShell` + `WebEditor`) |
| Mobile / Tablet browser | `web` | Responsive `WebApp` + non-blocking installation invitation |
| Installed iPhone / Android PWA | `pwa` | `PwaApp` (`PwaShell` + `PwaEditor` + `PwaViewportProvider`) |
| Installed Tablet / Desktop PWA | `pwa` | Adaptive `PwaApp` (`data-viewport="medium\|expanded"`) |
| Tauri desktop application | `tauri` | `WebApp` wrapped in `DesktopUpdates` |
| Native iOS application | Native Swift + `apps/ios/Engine` | Unchanged |

## 1. Runtime Detection & Isolation Boundaries

- **Authoritative detection (`apps/web/src/bootstrap/detectRuntime.ts`):**
  1. Checks Tauri (`__TAURI_INTERNALS__`) → `'tauri'`.
  2. Checks installed display modes (`navigator.standalone === true`, `(display-mode: standalone)`, `(display-mode: minimal-ui)`, `(display-mode: window-controls-overlay)`) → `'pwa'`.
  3. Ordinary browser tabs — including narrow windows, mobile/tablet browsers, and browser fullscreen (`display-mode: fullscreen`) — always resolve to `'web'`.
- **Single mount (`apps/web/src/bootstrap/AppBootstrap.tsx`):** Mounts ONLY `PwaApp` or `WebApp` — never both simultaneously.
- **CSS isolation:**
  - `html[data-app="pwa"]` owns all PWA stylesheets (`apps/web/src/pwa/styles/pwa.css` + `apps/web/src/styles/mobile/*.css`), adapting cleanly across `data-viewport="compact"`, `"medium"`, and `"expanded"`.
  - `html[data-app="web"]` and `html[data-app="tauri"]` load `apps/web/src/web/styles/web-responsive.css` and are completely insulated from PWA standalone overrides, body locks, and mobile keyboard rules.
- **Enforced import boundaries (`.dependency-cruiser.cjs`):**
  - `web-must-not-import-pwa`: `apps/web/src/web/**` cannot import `apps/web/src/pwa/**`.
  - `pwa-must-not-import-web`: `apps/web/src/pwa/**` cannot import `apps/web/src/web/**`.
  - `shared-must-not-import-app-shells`: `apps/web/src/shared/**` and `apps/web/src/installation/**` cannot import `apps/web/src/web/**` or `apps/web/src/pwa/**`.

## 2. Installation Experience (Browser Web Only)

- **Early capture (`apps/web/src/installation/useInstallPrompt.ts`):** `initInstallCapture()` runs at startup in `main.tsx` before React mounts, capturing `beforeinstallprompt` and `appinstalled`.
- **Android & Chromium:** Primary CTA invokes the real browser `prompt()` and handles `userChoice` (`accepted` / `dismissed`) and `appinstalled`. When unavailable (e.g., Firefox, Samsung Internet, or previously dismissed prompt), falls back cleanly to `AndroidInstallGuide`.
- **iPhone & iPad (`IOSInstallGuide.tsx`):** Shows localized step-by-step instructions with vector browser controls (`Share → Add to Home Screen → Open as Web App → Add`). In-app browsers (Instagram, Telegram, WhatsApp, etc.) receive explicit "Open in Safari" guidance with a copy-link button.
- **Non-blocking & respectful:** `InstallBanner` appears only in mobile/tablet Browser Web, auto-hides during typing or blocking modals, persists dismissals for a 7-day cooldown (`nevis.install.dismissedAt`), and is NEVER mounted inside installed PWA or Tauri. A manual install button remains available in **Web Settings → General**.

## 3. Centralized PWA Viewport & Editor

- **`PwaViewportProvider` (`apps/web/src/pwa/platform/PwaViewportProvider.tsx`):** Single authoritative `visualViewport`, keyboard height, `offsetTop`, and orientation manager for the installed PWA.
- **`useWorkspaceDocument` (`apps/web/src/shared/editor/useWorkspaceDocument.ts`):** Shared Yjs/TipTap document lifecycle reused by both `WebEditor` and `PwaEditor`, preventing editor recreation during keyboard toggles, bottom sheets, or orientation changes.

## 4. Manifest, Service Worker & Offline Startup

- `apps/web/public/manifest.webmanifest` defines `"id": "/"`, `"start_url": "/"`, `"scope": "/"`, `"display": "standalone"`, and maskable/standard icons (preserving existing installed PWA identity).
- `apps/web/pwa/plugin.ts` precaches `index.html`, icons, CSS, `.woff2` fonts, and the static dependency graph for BOTH `WebApp` and `PwaApp`, guaranteeing offline startup for both shells after first installation.
- `apps/web/pwa/sw.js` never caches `/v1`, `/mcp`, `/oauth`, or `/.well-known`, keeps 2 shell cache versions for open tabs, and waits for explicit user confirmation (`UpdatePrompt.tsx`) before calling `skipWaiting()`.

## 5. Verification

```sh
# Dependency boundaries + typecheck across all packages
corepack pnpm check

# Automated Web vs PWA separation, installation, mobile PWA & desktop Web tests
corepack pnpm --dir apps/web exec playwright test --project=chromium web-pwa-separation mobile-home-m16 page-actions

# Production service worker + offline cold boot check (against a server serving apps/web/dist)
cd apps/web && node tests/pwa-check.mjs http://localhost:8787
```

## 6. Real-Device QA Checklist (Cannot Be Substituted by Automation)

Because Playwright emulates `navigator.standalone` and user agents without running real mobile OS browsers or iOS WebKit keyboards, verify the following on physical devices before major releases:

- [ ] **iPhone Safari (Browser Web):** Visit Nevis in Safari → confirm responsive Web loads with the Persian/English install banner → tap Install → confirm iOS guide opens → tap "Not now" → confirm banner stays dismissed on reload.
- [ ] **iPhone Home Screen PWA:** Add to Home Screen → launch from icon → confirm dedicated PWA shell opens with zero install prompts, clean status bar / safe area, and isolated storage sign-in / workspace recovery works cleanly.
- [ ] **iPhone PWA Editor Keyboard:** Edit a long Persian/English note with tables, code blocks, and empty checklist items → confirm caret stays above keyboard + toolbar, manual scrolling is never snapped back, and tapping far away moves the caret cleanly.
- [ ] **iPhone / Android Offline Cold Boot:** Open PWA online → force-quit app → enable Airplane Mode → relaunch from Home Screen → confirm app boots offline and opens cached notes.
- [ ] **Android Chrome (Browser → Install → Standalone):** Visit in Chrome → verify native `beforeinstallprompt` triggers from "Install Nevis" → launch installed icon → verify PWA shell opens with Android system back working cleanly.
- [ ] **iPad / Desktop Installed PWA:** Launch installed PWA on iPad or desktop Chrome/Edge → rotate / resize window and attach external keyboard → verify runtime stays `pwa` and adaptive layout renders cleanly without horizontal overflow.
