<div align="center">

<img src="spike/tiptap/src-tauri/icons/128x128.png" alt="Nevis" width="96" height="96">

# Nevis.

**A local-first notes workspace with first-class Persian and right-to-left support.**

Block editor · linked notes and graph · spaced-repetition flashcards · optional sync

[![Build installers](https://img.shields.io/github/actions/workflow/status/0xVexor/Nevis/release.yml?label=build)](https://github.com/0xVexor/Nevis/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/0xVexor/Nevis?include_prereleases&label=release)](https://github.com/0xVexor/Nevis/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-6c72ff)
![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24c8db)

[Download](https://github.com/0xVexor/Nevis/releases) · [Website](https://0xvexor.github.io/Nevis/) · [Privacy](https://0xvexor.github.io/Nevis/privacy.html) · [فارسی](README.fa.md)

<br>

<img src="docs/screenshots/editor.png" alt="Nevis editor with a bilingual English and Persian note, tags, and page links" width="100%">

</div>

---

## Why Nevis

Write in Persian and English on the same page. Set text direction **per block** for paragraphs, lists, tables, and callouts. Use page links and backlinks to navigate between related notes.

Nevis keeps your notes in a workspace folder on your computer. You can work offline without an account. Sign in if you want to sync a workspace across devices.

## Features

### Editor

- **Per-block text direction**: `/rtl`, `/ltr`, `/auto`, `Ctrl+Shift+←/→`, and the Word-style left/right `Ctrl+Shift` shortcut.
- **Rich blocks**: headings, lists, checklists, quotes, RTL tables, callouts, collapsible toggles, images, and horizontal rules.
- **Math**: inline and block formulas with KaTeX (`$x$`, `$$`).
- **Diagrams**: write [Mermaid](https://mermaid.js.org/) text and get a live diagram, with zoom/pan and one-click conversion back to code. Pasting Mermaid text is detected automatically.
- **Code blocks**: 24 languages with syntax highlighting, auto-detection, and sensible `Tab` / `Enter` indentation.
- **Markdown-native**: live shortcuts as you type, and raw Markdown paste.
- **Command menu** on `/` and `Ctrl+/` (also works on a Persian keyboard layout); with text selected it transforms the selection.
- **Page links** with `[[`, `@`, or `/link`, plus automatic **backlinks** on every page.
- **Find in page** (`Ctrl+F`) that understands Persian letter variants and ZWNJ.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/editor-blocks.png" alt="A note with a JavaScript code block, a KaTeX formula, and a Mermaid diagram"></td>
<td width="50%"><img src="docs/screenshots/reader.png" alt="Reading mode showing a page like a sheet of paper"></td>
</tr>
<tr>
<td align="center"><sub>Code, KaTeX formulas, and Mermaid diagrams</sub></td>
<td align="center"><sub>Reading mode: distraction-free, adjustable text size and width, progress</sub></td>
</tr>
</table>

### Workspace

- **Pages, sub-pages and folders** with drag and drop, favorites, icons and gradient or image covers.
- **Tags and status** (to do / in progress / done) on every page, and a sortable, filterable **Pages table**.
- **Graph view** of how your pages link together, for the whole vault or around the current page.
- **Quick search and command palette** on `Ctrl+K`.
- **Templates**: lecture, chapter summary, exercise, meeting notes, to-do list.
- **Reading mode** (`Ctrl+.`): a read-only, paper-like view with outline and progress.
- **Print / PDF** with clean print styles.
- **Appearance**: light, dark or system theme, accent colors, backgrounds, editor fonts, and an English / Persian interface.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/graph.png" alt="Graph view of linked pages"></td>
<td width="50%"><img src="docs/screenshots/table.png" alt="All Pages table with titles, tags, and status"></td>
</tr>
<tr>
<td align="center"><sub>Graph view</sub></td>
<td align="center"><sub>Pages table</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/search.png" alt="Quick search with highlighted matches"></td>
<td width="50%"><img src="docs/screenshots/templates.png" alt="Template gallery"></td>
</tr>
<tr>
<td align="center"><sub>Quick search (<code>Ctrl+K</code>)</sub></td>
<td align="center"><sub>Templates</sub></td>
</tr>
</table>

### Study

- **Flashcards from your notes**: every toggle block is a card (title is the question, content is the answer).
- **Spaced repetition** (SM-2 style) with *again / hard / good / easy* grading, per page or across the whole vault.

<img src="docs/screenshots/flashcards.png" alt="Flashcard review showing a question and the Show answer button" width="70%">

### Your data

- **Local workspace files.** Pages are JSON, and attachment filenames are based on their content.
- **Version history**: up to 40 versions per page, with preview and restore.
- **Page trash** keeps deleted pages for seven days.
- **Import** Markdown files and **Obsidian vaults** (folders, `[[links|alias]]`, `![[images]]`, `#tags`, front matter, callouts).
- **Export** to a zip (folder structure, `assets/`, front matter) or a JSON backup.

### Sync across devices

- **Optional sync** uses the default Nevis server or [a server you host](server/README.md).
- **Concurrent edits** to separate blocks can merge automatically. Review and resolve conflicting edits from the affected page.

### Make it yours

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dark.png" alt="Dark theme"></td>
<td width="50%"><img src="docs/screenshots/settings.png" alt="Appearance settings with theme, accent color, and sidebar options"></td>
</tr>
<tr>
<td align="center"><sub>Dark theme</sub></td>
<td align="center"><sub>Themes, accent colors, and sidebar styles</sub></td>
</tr>
</table>

<img src="docs/screenshots/home.png" alt="Nevis Home with recent pages, favorites, and quick actions" width="100%">

## Download

Get the latest installer from the **[Releases](https://github.com/0xVexor/Nevis/releases)** page:

| Platform | File |
|---|---|
| Windows 10 / 11 | `.exe` (NSIS) |
| macOS (Intel and Apple Silicon) | Universal `.dmg` or `.pkg` |

> **First-run warnings.** Installers are not code-signed yet.
> On **Windows**, SmartScreen may show *Unknown publisher*: choose *More info → Run anyway*.
> On **macOS**, right-click the app and choose *Open* the first time.

## In-app updates

Desktop builds configured for signed updates check GitHub's Latest release automatically and show an in-app notice. Open **Settings → About → Updates** to check manually or enable **Receive pre-release updates** (off by default). Download the update, then choose **Install and restart**; pending edits are saved before installation. Existing users need one manual installation of a version with this feature. Release maintainers: [signing setup and publishing](docs/updates.md).

## How your data is stored

A **workspace** (also called a vault) is a folder you choose when you create or open it in the desktop app. Nevis stores your pages and attachments there.

```
MyVault/
  .nevis/vault.json            vault format version
  pages/<id>.json              one file per page or folder (TipTap document + metadata)
  files/ab/<sha256>            attachments, content-addressed (never conflict)
  history/<pageId>/<ts>.json   previous versions of a page (up to 40)
  kv/<key>.json                settings (e.g. flashcard schedule)
```

Design notes: file names are IDs, not titles, so renames and moves never create conflicts; every write is atomic (temp file → `fsync` → rename); one edit touches exactly one file. The reasoning is in [ADR-0003](docs/adr/0003-vault-and-sync.md).

## Built with

| | |
|---|---|
| Shell | [Tauri 2](https://tauri.app/) (Rust) |
| UI | React 19, TypeScript, Vite |
| Editor | [TipTap 3](https://tiptap.dev/) (ProseMirror) |
| Math / diagrams | KaTeX, Mermaid |
| Storage | Plain files in a vault folder; IndexedDB when run in a browser |

## Build from source

**Prerequisites:** Node.js 22.18+, Rust (stable), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS (on Windows: Visual Studio Build Tools with *Desktop development with C++*; on macOS: Xcode Command Line Tools).

```bash
git clone https://github.com/0xVexor/Nevis.git
cd Nevis/spike/tiptap
npm install
```

Run the desktop app in development:

```bash
npm run tauri dev
```

Or run the web UI in a browser. It starts with an empty workspace in IndexedDB.

```bash
npm run dev          # http://localhost:5173
```

Build installers for your platform (output in `src-tauri/target/release/bundle/`):

```bash
npm run tauri build
```

### Tests

```bash
# Node 22.18+ (uses node:sqlite and runs TypeScript directly)
for t in schema crash zip detect srs mermaid-detect; do node db/test-$t.mjs; done
node db/check-i18n.mjs                         # t('…') strings missing a Persian translation
cd spike/tiptap/src-tauri && cargo test        # Rust: vault, database, search index, backups
cd .. && npx tsc -b                            # type check
```

## Development and releases

`dev` is the development branch. Feature and fix pull requests target `dev`; final releases reach `main` through a release pull request from `dev`.

See [the Git workflow](docs/git-flow.md) for the complete process. The installer workflow builds Windows and universal macOS packages from final version tags on `main` and publishes a release after both platforms succeed. [Nevis 1.0.0 release notes](docs/releases/v1.0.0.md).

## Repository layout

| Path | Contents |
|---|---|
| `spike/tiptap/` | The app: React UI (`src/`) and the Tauri shell (`src-tauri/`) |
| `spike/tiptap/src-tauri/src/` | Rust: `vault`, `database`, `index`, `portable` (backups), `registry` |
| `db/` | SQLite migrations, Persian normalization, and the Node test suite |
| `docs/` | Design docs, [architecture decision records](docs/adr/), and the project site |

## Roadmap

- Code-signed installers (Windows and macOS)
- Mobile apps (iOS / Android) on the same vault format
- A local SQLite index for full-text search and backlinks on very large vaults

## Privacy

Nevis runs on your computer. It has no analytics or telemetry and sends your notes nowhere, unless you turn on sync: then your files go to the sync server you chose. That server is blind to structure but is **not end-to-end encrypted**, so whoever runs it can read your files in plaintext (use HTTPS, and only a server you trust; see [the server README](server/README.md)). Full details: [Privacy Policy](https://0xvexor.github.io/Nevis/privacy.html).

---

<div align="center">
<sub>Made by Vexor.</sub>
</div>
