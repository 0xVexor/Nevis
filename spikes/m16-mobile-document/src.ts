import * as Y from 'yjs'
import { createEditor } from '@nevis/editor'
import '@nevis/editor/editor.css'
import './style.css'

const key = 'nevis-m16-document-v1'
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `<main class="shell"><header class="topbar"><button class="back" aria-label="Back to documents"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m15 18-6-6 6-6"/></svg></button><div class="top-label">Document</div><span class="saved" aria-live="polite">Saved on this device</span></header><section class="list-view"><div class="intro"><span class="mark">✳</span><span>Nevis <span class="muted">/ Documents</span></span></div><h1>Your space to think.</h1><p>A quiet place for everything you want to remember.</p><button class="document-card"><span class="doc-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 3.75h8l4 4V20H6z"/><path d="M14 3.75v4h4M9 12h6M9 15h6"/></svg></span><span><strong class="card-title">A new note</strong><small>Tap to open and start writing</small></span><span class="arrow">›</span></button><p class="local-note">This is a local test document. It does not sync.</p></section><section class="document-view" hidden><div class="paper"><div class="document-meta"><span class="doc-symbol">✳</span><span>Personal note</span></div><textarea class="title" rows="1" aria-label="Document title" placeholder="Untitled" maxlength="160"></textarea><div class="rule"></div><div class="editor-host"></div></div></section><nav class="editing-bar" aria-label="Text formatting" hidden><button data-action="bold" aria-label="Bold"><b>B</b></button><button data-action="italic" aria-label="Italic"><i>I</i></button><button data-action="heading" aria-label="Heading"><b>H</b></button><button data-action="bullet" aria-label="Bullet list">☷</button><span class="bar-divider"></span><button data-action="done" class="done">Done</button></nav></main>`
const doc = new Y.Doc()
let stored: { title?: string; data?: number[] } = {}
try { stored = JSON.parse(localStorage.getItem(key) || '{}'); if (stored.data) Y.applyUpdate(doc, new Uint8Array(stored.data)) } catch { /* keep the test document usable if old data is invalid */ }
const title = app.querySelector<HTMLTextAreaElement>('.title')!
const cardTitle = app.querySelector<HTMLElement>('.card-title')!
const saved = app.querySelector<HTMLElement>('.saved')!
const list = app.querySelector<HTMLElement>('.list-view')!
const view = app.querySelector<HTMLElement>('.document-view')!
const bar = app.querySelector<HTMLElement>('.editing-bar')!
const editor = createEditor(doc, app.querySelector<HTMLElement>('.editor-host')!, { placeholder: () => 'Start writing…', ownFindBar: false })
title.value = stored.title || ''
function resizeTitle() { title.style.height = 'auto'; title.style.height = `${title.scrollHeight}px` }
function persist() { try { localStorage.setItem(key, JSON.stringify({ title: title.value, data: Array.from(Y.encodeStateAsUpdate(doc)) })); saved.textContent = 'Saved on this device'; cardTitle.textContent = title.value.trim() || 'A new note' } catch { saved.textContent = 'Could not save' } }
title.addEventListener('input', () => { resizeTitle(); persist() })
doc.on('update', persist)
resizeTitle(); cardTitle.textContent = title.value.trim() || 'A new note'
function showDocument(open: boolean) { list.hidden = open; view.hidden = !open; app.classList.toggle('in-document', open); if (!open) { (document.activeElement as HTMLElement | null)?.blur(); bar.hidden = true; persist() } else { resizeTitle() } }
app.querySelector('.document-card')!.addEventListener('click', () => showDocument(true))
app.querySelector('.back')!.addEventListener('click', () => showDocument(false))
app.addEventListener('focusin', e => { if ((e.target as HTMLElement).closest('.editor-host')) bar.hidden = false })
app.addEventListener('focusout', () => setTimeout(() => { if (!app.querySelector('.editor-host')?.contains(document.activeElement) && !bar.contains(document.activeElement)) bar.hidden = true }, 150))
bar.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).closest('[data-action]')) e.preventDefault() })
bar.addEventListener('click', e => { const action = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]')?.dataset.action; if (!action) return; if (action === 'done') { (document.activeElement as HTMLElement | null)?.blur(); bar.hidden = true; return } const chain = editor.chain().focus(); if (action === 'bold') chain.toggleBold().run(); if (action === 'italic') chain.toggleItalic().run(); if (action === 'heading') chain.toggleHeading({level: 2}).run(); if (action === 'bullet') chain.toggleBulletList().run() })
