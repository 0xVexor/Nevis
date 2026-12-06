import { strFromU8, unzipSync } from 'fflate'
import { createEditor, markdownToHtml } from '@nevis/editor'
import type { Workspace } from './workspace'

interface MdEntry {
  pathParts: string[]
  title: string
  body: string
}

function parseMarkdownEntry(rawPath: string, content: string): MdEntry {
  let text = content.replace(/^\uFEFF/, '')
  // Strip YAML frontmatter if present
  if (text.startsWith('---\n') || text.startsWith('---\r\n')) {
    const end = text.indexOf('\n---', 3)
    if (end !== -1) {
      text = text.slice(end + 4).replace(/^\r?\n/, '')
    }
  }
  const parts = rawPath.split('/').filter(Boolean)
  const fileName = parts.pop() || 'Untitled.md'
  let title = fileName.replace(/\.(md|markdown|txt)$/i, '').trim()
  const lines = text.split(/\r?\n/)
  const first = lines[0]?.trim() ?? ''
  if (first.startsWith('# ')) {
    const h1 = first.slice(2).trim()
    if (h1) title = h1
    lines.shift()
    if (lines[0]?.trim() === '') lines.shift()
    text = lines.join('\n')
  }
  return { pathParts: parts, title: title || 'Untitled', body: text }
}

/** Imports `.md` / `.txt` files or a `.zip` archive of Markdown notes (e.g. Obsidian / Notion) into the workspace. */
export async function importMarkdownFiles(ws: Workspace, files: File[]): Promise<number> {
  const entries: MdEntry[] = []
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const buf = new Uint8Array(await file.arrayBuffer())
      const unzipped = unzipSync(buf)
      for (const [name, data] of Object.entries(unzipped)) {
        if (name.endsWith('/') || name.includes('__MACOSX/') || !/\.(md|markdown|txt)$/i.test(name)) continue
        entries.push(parseMarkdownEntry(name, strFromU8(data)))
      }
    } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
      entries.push(parseMarkdownEntry(file.name, await file.text()))
    }
  }
  if (!entries.length) return 0

  const folderCache = new Map<string, string>()
  const ensureFolder = async (parts: string[]): Promise<string> => {
    let parent = ''
    let key = ''
    for (const seg of parts) {
      key = key ? `${key}/${seg}` : seg
      const cached = folderCache.get(key)
      if (cached) { parent = cached; continue }
      const existing = ws.data.pages.find(p => !p.trashed && ws.isFolder(p.id) && (p.parent ?? '') === parent && p.title.trim() === seg)
      if (existing) {
        folderCache.set(key, existing.id)
        parent = existing.id
      } else {
        const id = await ws.newFolder(parent, seg)
        folderCache.set(key, id)
        parent = id
      }
    }
    return parent
  }

  let count = 0
  for (const entry of entries) {
    const parentId = await ensureFolder(entry.pathParts)
    const id = await ws.newPage(parentId, entry.title)
    if (entry.body.trim()) {
      const h = await ws.openDoc(id)
      try {
        const ed = createEditor(h.ydoc)
        try {
          ed.commands.setContent(markdownToHtml(entry.body))
        } finally {
          ed.destroy()
        }
      } finally {
        await ws.closeDoc(id)
      }
    }
    count++
  }
  return count
}
