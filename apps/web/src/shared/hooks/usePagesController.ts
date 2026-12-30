import { useMemo, useState } from 'react'
import { normalizeForSearch as normalizeFa } from '@nevis/text-fa'
import { pageExcerpt } from '../../shell/docNode'
import { allTags, wordCount } from '../../shell/meta'
import type { Page, PageStatus } from '../../shell/model'

export type PagesSortKey = 'title' | 'path' | 'status' | 'updatedAt' | 'words'
export type PagesStatusFilter = '' | PageStatus | 'none'

const STATUS_ORDER: Record<string, number> = { todo: 1, doing: 2, done: 3 }

export interface PageRowModel {
  p: Page
  path: string
  words: number
}

/**
 * Shared business logic controller for page listing, filtering, tag matching,
 * path derivation, word count, sorting, and incremental pagination.
 */
export function usePagesController(
  pages: Page[],
  options?: {
    excludeDatabases?: boolean
    initialQ?: string
    initialSort?: { key: PagesSortKey; dir: 1 | -1 }
    initialCap?: number
  },
) {
  const excludeDatabases = options?.excludeDatabases ?? false
  const [q, setQ] = useState(options?.initialQ ?? '')
  const [tags, setTags] = useState<string[]>([])
  const [status, setStatus] = useState<PagesStatusFilter>('')
  const [cap, setCap] = useState(options?.initialCap ?? 100)
  const [sort, setSort] = useState<{ key: PagesSortKey; dir: 1 | -1 }>(options?.initialSort ?? { key: 'updatedAt', dir: -1 })

  const byId = useMemo(() => new Map(pages.map(p => [p.id, p])), [pages])
  const real = useMemo(
    () => pages.filter(p => p.kind !== 'folder' && (!excludeDatabases || !p.database)),
    [pages, excludeDatabases],
  )

  const pathOf = (p: Page) => {
    const parts: string[] = []
    for (let c = p.parentId ? byId.get(p.parentId) : undefined; c; c = c.parentId ? byId.get(c.parentId) : undefined) {
      parts.unshift(c.title || '…')
    }
    return parts.join(' / ')
  }

  const shortPath = (path: string) => {
    const parts = path.split(' / ')
    return parts.length > 2 ? '… / ' + parts.slice(-2).join(' / ') : path
  }

  const tagList = useMemo(() => allTags(real), [real])
  const isOn = (tag: string) => tags.some(x => normalizeFa(x) === normalizeFa(tag))
  const toggleTag = (tag: string) => {
    setTags(s => (s.some(x => normalizeFa(x) === normalizeFa(tag)) ? s.filter(x => normalizeFa(x) !== normalizeFa(tag)) : [...s, tag]))
  }

  const used = useMemo(() => {
    const count = new Map<string, number>()
    for (const p of real) for (const tag of p.tags ?? []) count.set(tag, (count.get(tag) ?? 0) + 1)
    return [...tagList].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0))
  }, [real, tagList])

  const chipTags = used.filter((tag, i) => i < 10 || isOn(tag))
  const moreTags = used.filter(tag => !chipTags.includes(tag))

  const rows: PageRowModel[] = useMemo(() => {
    const words = normalizeFa(q).split(/\s+/).filter(Boolean)
    const list = real
      .filter(p => !words.length || words.every(w => normalizeFa(`${p.title} ${pageExcerpt(p.content)} ${(p.tags ?? []).join(' ')} ${pathOf(p)}`).includes(w)))
      .filter(p => tags.every(tag => (p.tags ?? []).some(x => normalizeFa(x) === normalizeFa(tag))))
      .filter(p => (status === '' ? true : status === 'none' ? !p.status : p.status === status))
      .map(p => ({ p, path: pathOf(p), words: wordCount(p) }))

    const val = (r: PageRowModel) =>
      sort.key === 'title' ? r.p.title : sort.key === 'path' ? r.path : sort.key === 'status' ? (r.p.status ? STATUS_ORDER[r.p.status] : 9) : sort.key === 'words' ? r.words : r.p.updatedAt

    return list.sort((a, b) => {
      const x = val(a)
      const y = val(b)
      return (typeof x === 'string' ? x.localeCompare(String(y), 'fa') : (x as number) - (y as number)) * sort.dir
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, q, tags, status, sort])

  const filtered = q.trim() !== '' || tags.length > 0 || status !== ''
  const clear = () => { setQ(''); setTags([]); setStatus('') }
  const showMore = () => setCap(c => c + 100)
  const toggleSort = (key: PagesSortKey) => setSort(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))

  return {
    q,
    setQ,
    tags,
    status,
    setStatus,
    cap,
    showMore,
    sort,
    setSort,
    toggleSort,
    real,
    rows,
    tagList,
    chipTags,
    moreTags,
    isOn,
    toggleTag,
    filtered,
    clear,
    shortPath,
  }
}
