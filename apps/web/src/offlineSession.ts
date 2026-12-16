import type { Me, WorkspaceInfo } from './auth'

const ME_KEY = 'nevis.offline.me'
const WS_PREFIX = 'nevis.offline.ws.'

export function saveCachedMe(me: Me): void {
  try { localStorage.setItem(ME_KEY, JSON.stringify(me)) } catch { /* private window */ }
}

export function loadCachedMe(): Me | null {
  try {
    const raw = localStorage.getItem(ME_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Me
    return parsed?.account?.id ? parsed : null
  } catch {
    return null
  }
}

export function saveCachedWorkspaces(accountId: string, list: WorkspaceInfo[]): void {
  try { localStorage.setItem(WS_PREFIX + accountId, JSON.stringify(list)) } catch { /* private window */ }
}

export function loadCachedWorkspaces(accountId: string): WorkspaceInfo[] {
  try {
    const raw = localStorage.getItem(WS_PREFIX + accountId)
    if (!raw) return []
    const parsed = JSON.parse(raw) as WorkspaceInfo[]
    return Array.isArray(parsed) ? parsed.filter(w => typeof w?.id === 'string' && w.id) : []
  } catch {
    return []
  }
}

export function clearCachedSession(): void {
  try {
    const cached = loadCachedMe()
    localStorage.removeItem(ME_KEY)
    if (cached?.account?.id) localStorage.removeItem(WS_PREFIX + cached.account.id)
  } catch { /* private window */ }
}
