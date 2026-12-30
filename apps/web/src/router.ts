// A tiny hash router: `#/home`, `#/all`, `#/templates`, `#/settings`, `#/page/<id>`. The hash keeps every screen linkable and the back button working,
// and needs nothing from the server.
import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'home' | 'all' | 'templates' | 'graph' | 'tasks' | 'trash' | 'cards' | 'databases' | 'drawings' }
  | { name: 'files'; folder?: string }
  | { name: 'settings'; tab?: string }
  | { name: 'page'; id: string }
  | { name: 'row'; db: string; id: string }
  | { name: 'share'; token: string }

export function parse(hash: string): Route {
  const [, a, b] = /^#\/?([^/]*)\/?(.*)$/.exec(hash) ?? []
  if (a === 'page' && b) return { name: 'page', id: decodeURIComponent(b) }
  if (a === 'share' && b) return { name: 'share', token: decodeURIComponent(b) }
  if (a === 'row' && b) { const [db, id] = b.split('/'); if (db && id) return { name: 'row', db: decodeURIComponent(db), id: decodeURIComponent(id) } }
  if (a === 'settings') return { name: 'settings', tab: b ? decodeURIComponent(b) : undefined }
  if (a === 'files') return { name: 'files', folder: b ? decodeURIComponent(b) : undefined }
  if (a === 'all' || a === 'templates' || a === 'graph' || a === 'tasks' || a === 'trash' || a === 'cards' || a === 'databases' || a === 'drawings') return { name: a }
  return { name: 'home' }
}
export const href = (r: Route): string => {
  if (r.name === 'page') return `#/page/${encodeURIComponent(r.id)}`
  if (r.name === 'share') return `#/share/${encodeURIComponent(r.token)}`
  if (r.name === 'row') return `#/row/${encodeURIComponent(r.db)}/${encodeURIComponent(r.id)}`
  if (r.name === 'settings' && r.tab) return `#/settings/${encodeURIComponent(r.tab)}`
  if (r.name === 'files' && r.folder) return `#/files/${encodeURIComponent(r.folder)}`
  return `#/${r.name}`
}
export const go = (r: Route) => { location.hash = href(r) }

const subscribe = (cb: () => void) => { addEventListener('hashchange', cb); return () => removeEventListener('hashchange', cb) }
export const useRoute = (): Route => {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  return parse(hash)
}
