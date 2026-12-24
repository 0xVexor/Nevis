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
  - `InputCapabilities` (`coarsePointer`, `hover`, `touch`) & `PlatformCapabilities` (`os`, `browser`, `isTablet`, `standalone`, `displayMode`): handle input ergonomics and platform-specific workarounds.
- **Single mount (`apps/web/src/bootstrap/AppBootstrap.tsx`):** Mounts ONLY `PwaApp` or `WebApp` — never both simultaneously.
- **Complete independent presentation ownership:**
  - **Shared controllers & domain helpers (`apps/web/src/shared/`):**
    - `shared/hooks/`: `useWorkspaceController`, `useHomeData`, `useFilesOps`, `useSettingsController`, `useTasksController`, `useFlashcardsController`, `usePagesController`, `useTemplatesController`, `useGraphData`
    - `shared/editor/`: `useWorkspaceDocument`, `useRowDocument`, `useImageSelection`
    - `shared/components/`: `FlashcardTags`, `TemplatePreviewPaper`
    - Reusable graph canvas/layout engine: `shell/graph/useGraphEngine.ts` (zero Web/PWA UI panels)
    - Presentation-neutral modal shell: `DatabaseRowPeek.tsx` (mounted by `WebApp` with `WebRowPage`)
  - **Browser Web & Tauri presentation (`apps/web/src/web/`):**
    - `web/WebApp.tsx`, `web/shell/WebShell.tsx`, `web/editor/WebEditor.tsx`, `web/editor/WebImageBubble.tsx`
    - `web/screens/`: `WebHome`, `WebPages`, `WebFiles`, `WebTasks`, `WebFlashcards`, `WebTemplates`, `WebGraph`, `WebRowPage`, `WebSettings`, `WebTrash`
  - **Installed PWA presentation (`apps/web/src/pwa/`):**
    - `pwa/PwaApp.tsx`, `pwa/featurePolicy.ts`, `pwa/shell/PwaShell.tsx`, `pwa/editor/PwaEditor.tsx`, `pwa/editor/PwaImageBubble.tsx`, `pwa/platform/PwaViewportProvider.tsx`, `pwa/design-system/*`
    - `pwa/screens/`: `PwaHome`, `PwaPages`, `PwaFiles`, `PwaTasks`, `PwaFlashcards`, `PwaTemplates`, `PwaGraph`, `PwaSettings`, `PwaTrash`, `PwaUnsupportedScreen` (`PwaRowPage` stays isolated and unloaded while Databases are unavailable in PWA)
  - **PWA Feature Availability Policy (`apps/web/src/pwa/featurePolicy.ts`):** Boards and Databases are unavailable in installed PWA at all viewport sizes (`compact`, `medium`, `expanded`), while remaining fully functional in Browser Web and Tauri desktop. Direct links render `PwaUnsupportedScreen` gracefully without deleting or excluding underlying synced data. Embedded Excalidraw drawing blocks inside ordinary notes remain fully supported.
  - **Cohesive presentation-neutral / wrapper components:** `BoardPage.tsx`, `DrawingModal.tsx` (input-capability hint only), `History.tsx` & `ShareDialog.tsx` (`presentation="dialog" | "sheet"` container wrapper).
- **CSS isolation:**
  - `html[data-app="pwa"]` owns all PWA tokens and stylesheets (`apps/web/src/pwa/styles/pwa.css` + `apps/web/src/styles/mobile/*.css`), adapting cleanly across `data-viewport="compact"`, `"medium"`, and `"expanded"`.
  - `html[data-app="web"]` and `html[data-app="tauri"]` load `apps/web/src/web/styles/web-responsive.css` and are insulated from PWA standalone overrides, `--ios-*` tokens, body locks, and mobile keyboard rules.
  - Zero `max-width: 1024px` CSS runtime rules remain; responsive layout adaptations use container queries (`@container`) or `data-viewport`.
- **Enforced import boundaries (`.dependency-cruiser.cjs` + `tools/depcheck/test.mjs`):**
  - `web-must-not-import-pwa`: `apps/web/src/web/**` cannot import `apps/web/src/pwa/**`.
  - `pwa-must-not-import-web`: `apps/web/src/pwa/**` cannot import `apps/web/src/web/**`.
  - `shared-must-not-import-app-shells`: **no module outside `bootstrap/`, `web/`, or `pwa/`** (including `shared/`, `installation/`, legacy directories, AND root-level modules under `apps/web/src/*.ts(x)`) may import `web/**` or `pwa/**`.
  - `only-bootstrap-selects-app-shells`: only `main.tsx` and `bootstrap/**` may import `bootstrap/AppBootstrap`.
  - `no-circular`: circular dependencies fail `pnpm check`.
  - All rules are verified non-vacuous against negative and positive fixtures in `tools/depcheck/fixtures/`.

## 2. Engineering Guardrails for Future Development

### Adding a New Feature / Screen
When adding a feature with materially different Web and PWA presentation:
1. Implement shared business logic, queries, mutations, and validation in `apps/web/src/shared/hooks/` (or an existing `@nevis/*` domain package).
2. Implement Web presentation under `apps/web/src/web/screens/Web<Feature>.tsx` and register it in `WebApp.tsx` (including `prewarmWebChunks` if lazy-loaded).
3. Implement PWA presentation under `apps/web/src/pwa/screens/Pwa<Feature>.tsx` and register it in `PwaApp.tsx` (including `prewarmPwaChunks` if lazy-loaded so offline navigation works).
4. Scope any PWA-only CSS under `html[data-app="pwa"]` and any Web-only CSS under `html[data-app="web"]`.
5. Never branch on `mode === 'pwa'` / `useIsPwa()` inside a large shared screen component to return two different JSX trees.
6. Sharing a single component is appropriate ONLY when it is genuinely presentation-neutral (`BoardPage`, `DrawingModal`, `FlashcardTags`, `TemplatePreviewPaper`) or a cohesive thin container wrapper (`History`, `ShareDialog`).
7. Add equivalent Web and PWA Playwright assertions, verify offline behavior, and run `corepack pnpm check`.

### Adding or Modifying an Editor Entry Point
- Full document editors must reuse `createWorkspaceEditor` + a shared lifecycle hook (`useWorkspaceDocument` or `useRowDocument`) so the TipTap/Yjs instance is never destroyed during keyboard or orientation transitions.
- Web editors mount `Toolbar`, `LayoutControls`, `TableBubble`, `WebImageBubble`, and `EditorMenus`.
- PWA editors mount `MobileBlockBar` (consuming `usePwaViewportHandle()`), `PwaImageBubble`, and `EditorMenus` — NEVER desktop `Toolbar`, `LayoutControls`, `TableBubble`, or `WebImageBubble`.
- Ensure any PWA route with a full editor (e.g., `page`, `row`) sets `onPage` in `PwaApp.tsx` and `PwaShell.tsx` so `.app[data-mobile-page]` receives visual-viewport pinning.

## 3. Installation Experience (Browser Web Only)

- **Root-level coordinator (`apps/web/src/main.tsx` + `apps/web/src/installation/`):**
  - `initInstallCapture()` runs at startup before React mounts, capturing `beforeinstallprompt` and `appinstalled`.
  - `<InstallBanner />` and `<InstallSheet />` are mounted once at the root so mobile/tablet visitors can install Nevis **before login**, on workspace selection, and inside the authenticated Web app.
  - Automatically suppressed on public share links (`#/share/...`), email verification / password reset flows, sensitive auth recovery flows, the one-time recovery key screen, loading/unreachable states, active keyboard typing, and modal overlays. Never mounts inside installed PWA or Tauri.
- **Complete dismissal & event lifecycle (`useInstallPrompt.ts`):**
  - Persists a 7-day cooldown (`nevis.install.dismissedAt`) on both banner dismissal ("Not now" / close) **and** native browser `userChoice.outcome === 'dismissed'`, with an automatic in-memory fallback when `localStorage` is unavailable.
  - Locks `promptInFlight` to prevent duplicate `prompt()` invocations from rapid double-clicks; clears consumed events; falls back to the manual guide sheet if `prompt()` throws; listens for `appinstalled` to hide banner and manual Settings action.
  - Manual installation remains accessible in **Web Settings → General** whenever supported.
- **Capability-aware Android & iOS guides (`AndroidInstallGuide.tsx`, `IOSInstallGuide.tsx`):**
  - Android Chrome / Edge invoke real `beforeinstallprompt` or show Chrome instructions; Firefox & Samsung Internet show accurate browser-specific steps; Android in-app WebViews (Instagram, Telegram, WhatsApp, etc.) show "Open in Chrome" with a copy-link action; unsupported browsers show `'none'` instead of fake steps.
  - iOS Safari shows localized step-by-step instructions (`Share → Add to Home Screen → Open as Web App → Add`); iOS in-app browsers show "Open in Safari" with a copy-link action.

## 4. Centralized PWA Viewport, Keyboard & Caret Management

- **Single authoritative viewport owner (`apps/web/src/pwa/platform/PwaViewportProvider.tsx`):**
  - Owns the single application-level `window.visualViewport` subscription, layout/visual viewport measurements, editable-aware keyboard detection, `offsetTop` pinning, safe-area/orientation/visibility updates, and `--mobile-visible-height` / `--mobile-visible-top` CSS variables.
  - Combines `visualViewport` delta, active editable focus checks, and touch/mobile capability checks so height-only desktop PWA window resizing, tablet split-screen adjustments, zoom (`scale !== 1`), and non-editable focus NEVER trigger false keyboard states.
  - Exposes an imperative zero-rerender subscription bus (`PwaViewportHandle`) so editor caret logic reacts to viewport frames without triggering React tree rerenders.
  - Owns one cancellable 320ms WebKit spring-keyboard settle check on focus/orientation/visualViewport resize transitions.
- **Coordinated caret visibility (`apps/web/src/editor/mobile/useMobileCaretReveal.ts`):**
  - Consumes `PwaViewportHandle` exclusively (no independent `visualViewport` listener).
  - Schedules one coordinated `requestAnimationFrame` for selection/typing/viewport updates and at most one cancellable 320ms settle fallback on initial focus only (viewport updates never chain additional 320ms timers).
  - Detects all manual user scrolls via touch drag (`>= 10px`), wheel/trackpad scroll, and non-programmatic scroller `scroll` events (distinguished by exact expected `scrollTop`), cancelling pending reveals so scrolling with the keyboard open is never snapped back. Resumes automatically on actual typing (`update`) or explicit non-drag taps (`selectionUpdate`).

## 5. Manifest, Service Worker & Offline Startup

- `apps/web/public/manifest.webmanifest` preserves `"id": "/"`, `"start_url": "/"`, `"scope": "/"`, `"display": "standalone"`, and maskable/standard icons so existing installed PWAs upgrade seamlessly without creating duplicates.
- `apps/web/pwa/plugin.ts` precaches `index.html`, icons, CSS, `.woff2` fonts, and the static dependency graph for BOTH `WebApp` and `PwaApp`.
- `apps/web/pwa/sw.js` never caches `/v1`, `/mcp`, `/oauth`, or `/.well-known`, retains 2 shell cache versions (`KEEP = 2`) for open tabs during rollouts, and waits for explicit user confirmation (`UpdatePrompt.tsx`) before activating (`nevis-sw-activate`) — only reloading the tab that requested the update.

## 6. Verification Commands

```sh
# 1. Dependency boundaries (including negative/positive rule proofs) + typecheck across all packages
corepack pnpm check

# 2. All workspace Vitest unit tests + Go backend race tests
corepack pnpm test && corepack pnpm test:go

# 3. Production bundle build (includes precache manifest & Service Worker generation)
corepack pnpm --dir apps/web build

# 4. Cross-browser Web/PWA separation, touch, database row, and parity specs
corepack pnpm --dir apps/web exec playwright test tests/web-pwa-separation.spec.ts tests/web-pwa-parity.spec.ts --project=chromium --project=webkit --project=firefox

# 5. Full cross-browser Playwright regression suite
corepack pnpm --dir apps/web exec playwright test --project=chromium --project=webkit --project=firefox

# 6. Production Service Worker + offline cold boot + persistent browser process-restart + multi-build SW update
# (against a local nevis-server serving a disposable copy of apps/web/dist)
node apps/web/tests/pwa-check.mjs http://127.0.0.1:8792 chromium /tmp/disposable-dist
node apps/web/tests/pwa-check.mjs http://127.0.0.1:8792 webkit /tmp/disposable-dist
```

## 7. Real-Device QA Checklist (Cannot Be Substituted by Automation)

Because Playwright emulates `navigator.standalone` and user agents without running real mobile OS browsers or physical iOS/Android soft keyboards, verify the following on physical devices before production rollout:

- [ ] **iPhone Safari (Browser Web):** Visit Nevis before signing in → confirm install banner appears, hides while typing username/password, and opens the iOS guide on tap → tap "Not now" → confirm 7-day cooldown persists across reload.
- [ ] **iPhone Home Screen PWA:** Add to Home Screen → launch from icon → confirm dedicated PWA shell opens with zero install prompts, clean status bar / safe area, and isolated storage sign-in / workspace recovery works cleanly.
- [ ] **iPhone PWA Editor Keyboard:** Edit a long Persian/English note with tables, code blocks, and empty checklist items → confirm caret stays above keyboard + toolbar, manual scrolling is never snapped back, and tapping far away moves the caret cleanly.
- [ ] **iPhone / Android Offline Cold Boot:** Open PWA online → force-quit app → enable Airplane Mode → relaunch from Home Screen → edit a note offline → force-quit & relaunch offline → disable Airplane Mode → confirm edits sync cleanly with zero duplicates.
- [ ] **Android Chrome & In-App Browsers:** Verify native `beforeinstallprompt` dismissal respects the 7-day cooldown while Settings manual install remains available; verify Instagram/Telegram WebViews show "Open in Chrome".
- [ ] **iPad / Desktop Installed PWA:** Launch installed PWA on iPad or desktop Chrome/Edge → rotate / resize window and attach external keyboard → verify runtime stays `pwa` and adaptive `medium`/`expanded` layouts render without horizontal overflow.
