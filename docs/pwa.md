# Installable Web App (PWA) & Web/PWA Separation Architecture

Nevis runs two independent presentation applications from a single origin and build pipeline while sharing its underlying storage, CRDT synchronization, authentication, search, business controllers, and TipTap editor engine:

| Environment | Runtime (`html[data-app]`) | Application Root |
| --- | --- | --- |
| Desktop browser (any width) | `web` | `WebApp` (`WebShell` + `WebEditor` + `web/screens/*`) |
| Mobile / Tablet browser | `web` | Responsive `WebApp` + root-level non-blocking installation invitation |
| Installed iPhone / Android PWA | `pwa` | `PwaApp` (`PwaShell` + `PwaEditor` + `PwaViewportProvider` + `pwa/screens/*`) |
| Installed Tablet / Desktop PWA | `pwa` | Adaptive `PwaApp` (`data-viewport="medium\|expanded"`) |
| Tauri desktop application | `tauri` | `WebApp` wrapped in `DesktopUpdates` |
| Native iOS application | Native Swift + `apps/ios/Engine` | Unchanged |

## 1. Runtime Detection, Layout Separation & Enforced Boundaries

- **Authoritative runtime detection (`apps/web/src/bootstrap/detectRuntime.ts`):**
  1. Checks Tauri (`__TAURI_INTERNALS__`) → `'tauri'`.
  2. Checks installed display modes (`navigator.standalone === true`, `(display-mode: standalone)`, `(display-mode: minimal-ui)`, `(display-mode: window-controls-overlay)`) → `'pwa'`.
  3. Ordinary browser tabs — including narrow windows, touch-enabled laptops, mobile/tablet browsers, and ordinary browser fullscreen (`display-mode: fullscreen`) — always resolve to `'web'`.
- **Separate independent axes:**
  - `AppRuntime` (`'web' | 'pwa' | 'tauri'`): selects which application shell mounts (`AppBootstrap.tsx`). Never changes on viewport resize, rotation, or keyboard toggles.
  - `ViewportLayout` (`'compact' | 'medium' | 'expanded'`): adapts the active shell to its available width.
  - `InputCapabilities` (`coarsePointer`, `canHover`, `hasTouch`) & `PlatformCapabilities` (`os`, `browser`, `isTablet`, `standalone`, `visualViewport`): handle input ergonomics and platform-specific workarounds.
  - Legacy `useMobileLayout()` / `isMobileViewport()` aliases and root facade files (`EditorPane.tsx`, `WorkspaceView.tsx`, `shell/AppShell.tsx`) have been removed.
- **Single mount (`apps/web/src/bootstrap/AppBootstrap.tsx`):** Mounts ONLY `PwaApp` or `WebApp` — never both simultaneously.
- **Independent screen ownership:**
  - Shared controllers/hooks: `apps/web/src/shared/hooks/` (`useWorkspaceController`, `useHomeData`, `useFilesOps`, `useSettingsController`) and `apps/web/src/shared/editor/useWorkspaceDocument.ts`.
  - Web screens: `apps/web/src/web/screens/` (`WebHome`, `WebFiles`, `WebSettings`, `WebTrash`).
  - PWA screens: `apps/web/src/pwa/screens/` (`PwaHome`, `PwaFiles`, `PwaSettings`, `PwaTrash`).
- **CSS isolation:**
  - `html[data-app="pwa"]` owns all PWA tokens and stylesheets (`apps/web/src/pwa/styles/pwa.css` + `apps/web/src/styles/mobile/*.css`), adapting cleanly across `data-viewport="compact"`, `"medium"`, and `"expanded"`.
  - `html[data-app="web"]` and `html[data-app="tauri"]` load `apps/web/src/web/styles/web-responsive.css` and are insulated from PWA standalone overrides, `--ios-*` tokens, body locks, and mobile keyboard rules.
- **Enforced import boundaries (`.dependency-cruiser.cjs` + `tools/depcheck/test.mjs`):**
  - `web-must-not-import-pwa`: `apps/web/src/web/**` cannot import `apps/web/src/pwa/**`.
  - `pwa-must-not-import-web`: `apps/web/src/pwa/**` cannot import `apps/web/src/web/**`.
  - `shared-must-not-import-app-shells`: `shared`, `installation`, `ds`, `i18n`, `screens`, `views`, `shell`, `settings`, and `editor` cannot import `web/**` or `pwa/**` (prevents indirect coupling through legacy directories).
  - `only-bootstrap-selects-app-shells`: only `bootstrap/**` may import `web/**` or `pwa/**`.
  - All rules are verified against positive and negative fixtures in `tools/depcheck/fixtures/`.

## 2. Installation Experience (Browser Web Only)

- **Root-level coordinator (`apps/web/src/main.tsx` + `apps/web/src/installation/`):**
  - `initInstallCapture()` runs at startup before React mounts, capturing `beforeinstallprompt` and `appinstalled`.
  - `<InstallBanner />` and `<InstallSheet />` are mounted once at the root so mobile/tablet visitors can install Nevis **before login**, on workspace selection, and inside the authenticated Web app.
  - Automatically suppressed on public share links (`#/share/...`), email verification / password reset flows, sensitive auth recovery flows, the one-time recovery key screen, loading/unreachable states, active keyboard typing, and modal overlays. Never mounts inside installed PWA or Tauri.
- **Complete dismissal & event lifecycle (`useInstallPrompt.ts`):**
  - Persists a 7-day cooldown (`nevis.install.dismissedAt`) on both banner dismissal ("Not now" / close) **and** native browser `userChoice.outcome === 'dismissed'`, with an automatic in-memory fallback when `localStorage` is unavailable.
  - Locks `promptInFlight` to prevent duplicate `prompt()` invocations from rapid double-clicks; clears consumed events; listens for `appinstalled` to hide banner and manual Settings action.
  - Manual installation remains accessible in **Web Settings → General** whenever supported.
- **Capability-aware Android & iOS guides (`AndroidInstallGuide.tsx`, `IOSInstallGuide.tsx`):**
  - Android Chrome / Edge invoke real `beforeinstallprompt` or show Chrome instructions; Firefox & Samsung Internet show accurate browser-specific steps; Android in-app WebViews (Instagram, Telegram, WhatsApp, etc.) show "Open in Chrome" with a copy-link action; unsupported browsers show `'none'` instead of fake steps.
  - iOS Safari shows localized step-by-step instructions (`Share → Add to Home Screen → Open as Web App → Add`); iOS in-app browsers show "Open in Safari" with a copy-link action.

## 3. Centralized PWA Viewport, Keyboard & Caret Management

- **Single authoritative viewport owner (`apps/web/src/pwa/platform/PwaViewportProvider.tsx`):**
  - Owns the single application-level `window.visualViewport` subscription, layout/visual viewport measurements, keyboard height, `offsetTop`, safe-area/orientation updates, and `--mobile-visible-height` / `--mobile-visible-top` CSS variables.
  - Exposes an imperative zero-rerender subscription bus (`PwaViewportHandle`) so editor caret logic reacts to viewport frames without triggering React rerenders across the app tree.
- **Coordinated caret visibility (`apps/web/src/editor/mobile/useMobileCaretReveal.ts`):**
  - Consumes `PwaViewportHandle` exclusively (no independent `visualViewport` listener).
  - Uses one coordinated `requestAnimationFrame` pass plus one documented, cancellable 320ms WebKit keyboard-animation settle timer (replacing previous overlapping 140/360/620ms timers).
  - Respects user-initiated scrolling (`touchmove >= 10px` or `wheel`), distant paragraph taps, text selection, and Persian/IME composition without snapping back.
- **Shared document lifecycle (`apps/web/src/shared/editor/useWorkspaceDocument.ts`):** Prevents destroying/recreating the Yjs/TipTap editor instance on keyboard toggles, bottom sheets, or orientation changes.

## 4. Manifest, Service Worker & Offline Startup

- `apps/web/public/manifest.webmanifest` preserves `"id": "/"`, `"start_url": "/"`, `"scope": "/"`, `"display": "standalone"`, and maskable/standard icons so existing installed PWAs upgrade seamlessly without creating duplicates.
- `apps/web/pwa/plugin.ts` precaches `index.html`, icons, CSS, `.woff2` fonts, and the static dependency graph for BOTH `WebApp` and `PwaApp`.
- `apps/web/pwa/sw.js` never caches `/v1`, `/mcp`, `/oauth`, or `/.well-known`, retains 2 shell cache versions (`KEEP = 2`) for open tabs during rollouts, and waits for explicit user confirmation (`UpdatePrompt.tsx`) before activating (`nevis-sw-activate`) — only reloading the tab that requested the update.

## 5. Verification

```sh
# Dependency boundaries (including negative/positive rule proofs) + typecheck across all packages
corepack pnpm check

# Production bundle build (includes precache manifest & Service Worker generation)
corepack pnpm --dir apps/web build

# Automated Web vs PWA separation across Chromium, WebKit, and Firefox
corepack pnpm --dir apps/web exec playwright test tests/web-pwa-separation.spec.ts --project=chromium --project=webkit --project=firefox

# Production service worker + real offline PWA cold boot, offline edit, restart & sync recovery
# (against a local nevis-server serving apps/web/dist)
node apps/web/tests/pwa-check.mjs http://127.0.0.1:8790 chromium
```

## 6. Real-Device QA Checklist (Cannot Be Substituted by Automation)

Because Playwright emulates `navigator.standalone` and user agents without running real mobile OS browsers or physical iOS/Android soft keyboards, verify the following on physical devices before production rollout:

- [ ] **iPhone Safari (Browser Web):** Visit Nevis before signing in → confirm install banner appears, hides while typing username/password, and opens the iOS guide on tap → tap "Not now" → confirm 7-day cooldown persists across reload.
- [ ] **iPhone Home Screen PWA:** Add to Home Screen → launch from icon → confirm dedicated PWA shell opens with zero install prompts, clean status bar / safe area, and isolated storage sign-in / workspace recovery works cleanly.
- [ ] **iPhone PWA Editor Keyboard:** Edit a long Persian/English note with tables, code blocks, and empty checklist items → confirm caret stays above keyboard + toolbar, manual scrolling is never snapped back, and tapping far away moves the caret cleanly.
- [ ] **iPhone / Android Offline Cold Boot:** Open PWA online → force-quit app → enable Airplane Mode → relaunch from Home Screen → edit a note offline → force-quit & relaunch offline → disable Airplane Mode → confirm edits sync cleanly with zero duplicates.
- [ ] **Android Chrome & In-App Browsers:** Verify native `beforeinstallprompt` dismissal respects the 7-day cooldown while Settings manual install remains available; verify Instagram/Telegram WebViews show "Open in Chrome".
- [ ] **iPad / Desktop Installed PWA:** Launch installed PWA on iPad or desktop Chrome/Edge → rotate / resize window and attach external keyboard → verify runtime stays `pwa` and adaptive `medium`/`expanded` layouts render without horizontal overflow.
