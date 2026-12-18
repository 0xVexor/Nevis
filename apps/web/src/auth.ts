import { desktopFetch, invoke, isDesktop } from './desktop'

// Browser side of M4 sign-in: a cookie session (the server sets an HttpOnly cookie; scripts never see the token).
export interface Me { account: { id: string; username: string; email?: string; emailVerified?: boolean; admin?: boolean }; usedBytes: number; quotaBytes: number }
/** What the server tells before sign-in: how new accounts are made, and whether it can send e-mail. */
export interface ServerInfo { registration: 'open' | 'invite' | 'waitlist' | 'closed'; email: boolean; inviteCodes: boolean }
export interface WorkspaceInfo { id: string; name: string; role: string; head: number }
export class AuthError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const res = await (isDesktop ? desktopFetch : fetch)(path, { method, headers: { 'Nevis-Proto': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new AuthError(res.status, j?.error?.code ?? `http_${res.status}`, j?.error?.message ?? `HTTP ${res.status}`)
  return j
}

/** Proof of work for sign-up: find a counter so SHA-256(`challenge:counter`) has `bits` leading zero bits. */
async function solve(challenge: string, bits: number): Promise<number> {
  const enc = new TextEncoder()
  for (let c = 0; ; c++) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${challenge}:${c}`)))
    let zeros = 0
    for (const b of d) { if (b === 0) { zeros += 8; continue } zeros += Math.clz32(b) - 24; break }
    if (zeros >= bits) return c
  }
}

export const me = (): Promise<Me | null> => call('GET', '/v1/me').catch(e => { if (e instanceof AuthError && e.status === 401) return null; throw e })
/** Desktop: Rust signs in as a DEVICE and keeps the token in the keychain; what comes back has no token in it. */
async function deviceAuth(cmd: string, args: Record<string, unknown>): Promise<any> {
  const r = (await invoke(cmd, args)) as { status: number; text: string }
  const j = JSON.parse(r.text || '{}')
  if (r.status !== 200) throw new AuthError(r.status, j?.error?.code ?? `http_${r.status}`, j?.error?.message ?? `HTTP ${r.status}`)
  return j
}
export const signIn = (username: string, password: string, deviceName: string) =>
  isDesktop ? deviceAuth('auth_signin', { username, password, deviceName }) : call('POST', '/v1/auth/signin', { username, password, client: 'web', deviceName })
export const signOut = () => (isDesktop ? invoke('auth_signout') : call('POST', '/v1/auth/signout'))
export const workspaces = async (): Promise<WorkspaceInfo[]> => (await call('GET', '/v1/ws')).workspaces
export const createWorkspace = (id: string, name: string) => call('POST', '/v1/ws', { id, name })
export const renameWorkspace = (id: string, name: string): Promise<{ id: string; name: string }> => call('PATCH', `/v1/ws/${id}`, { name })
export const deleteWorkspace = (id: string): Promise<{ ok: boolean }> => call('DELETE', `/v1/ws/${id}`)
export interface MCPTokenInfo { id: string; name: string; prefix: string; createdAt: number; lastUsed: number }
export const listMCPTokens = async (): Promise<MCPTokenInfo[]> => (await call('GET', '/v1/mcp/tokens')).tokens
export const createMCPToken = (name: string): Promise<MCPTokenInfo & { token: string }> => call('POST', '/v1/mcp/tokens', { name })
export const revokeMCPToken = (id: string): Promise<{ ok: boolean }> => call('DELETE', `/v1/mcp/tokens/${id}`)
export type AppearanceValues = Record<string, string | number | null>
interface AppearanceResponse { accountId: string; values: AppearanceValues }
export const readAccountAppearance = (): Promise<AppearanceResponse> => call('GET', '/v1/me/appearance')
export const serverVersion = async (): Promise<string | undefined> => {
  const health = await call('GET', '/v1/health')
  return typeof health.version === 'string' && health.version ? health.version : undefined
}
export const writeAccountAppearance = (accountId: string, values: AppearanceValues, initialize = false): Promise<AppearanceResponse> =>
  call('PATCH', '/v1/me/appearance', { accountId, values, initialize })
/** A solved sign-up challenge, for every route that a robot must not flood. */
async function proof(): Promise<{ challenge: string; counter: number }> {
  const ch = await call('GET', '/v1/auth/challenge')
  return { challenge: ch.challenge, counter: ch.bits ? await solve(ch.challenge, ch.bits) : 0 }
}
/** `invite` is an invite code, or (on a waitlist server) the invitation from the e-mail. `email` is optional; the desktop app does not send it yet. */
export async function signUp(username: string, password: string, deviceName: string, invite: string, email = ''): Promise<{ recoveryKey?: string }> {
  const { challenge, counter } = await proof()
  if (isDesktop) return deviceAuth('auth_signup', { username, password, deviceName, invite: invite || null, challenge, counter })
  return call('POST', '/v1/auth/signup', { username, password, client: 'web', deviceName, invite: invite || undefined, email: email || undefined, challenge, counter })
}
export const serverInfo = async (): Promise<ServerInfo> => {
  const h = await call('GET', '/v1/health')
  return { registration: h.registration ?? 'closed', email: h.email === true, inviteCodes: h.inviteCodes === true }
}
export const joinWaitlist = async (email: string): Promise<void> => { await call('POST', '/v1/waitlist', { email, ...(await proof()) }) }
export const forgotPassword = async (email: string): Promise<void> => { await call('POST', '/v1/auth/password/forgot', { email, ...(await proof()) }) }
export const resetPassword = async (token: string, newPassword: string): Promise<void> => { await call('POST', '/v1/auth/password/reset', { token, newPassword }) }
export const verifyEmail = async (token: string): Promise<void> => { await call('POST', '/v1/auth/email/verify', { token }) }
export const setEmail = (email: string): Promise<{ ok: boolean; email: string; emailVerified: boolean }> => call('PUT', '/v1/me/email', { email })

/** A one-time link from an e-mail (`/#invite=…`, `/#verify=…`, `/#reset=…`), or a sign-up link with an invite code from Settings (`/#invite=XXXX-XXXX-XXXX`). The token is in the fragment, so no server log sees it. */
export type EmailLink = { kind: 'invite' | 'verify' | 'reset'; token: string }
export function takeEmailLink(): EmailLink | undefined {
  const m = /^#(invite|verify|reset)=([A-Za-z0-9_-]{12,})$/.exec(location.hash)
  if (!m) return undefined
  history.replaceState(null, '', location.pathname + location.search) // out of the address bar and the history
  return { kind: m[1] as EmailLink['kind'], token: m[2]! }
}
export async function recoverAccount(username: string, recoveryKey: string, newPassword: string, deviceName: string): Promise<{ recoveryKey: string }> {
  const { challenge, counter } = await proof()
  const args = { username, recoveryKey: recoveryKey.trim(), newPassword, deviceName, challenge, counter }
  return isDesktop ? deviceAuth('auth_recover', args) : call('POST', '/v1/auth/recover', { ...args, client: 'web' })
}
export const deviceLabel = (): string => (isDesktop ? 'Nevis Desktop' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Firefox/.test(navigator.userAgent) ? 'Firefox' : /Chrome/.test(navigator.userAgent) ? 'Chrome' : 'Safari')

/** Server admin (ADMIN_USERS): the waitlist. */
export interface WaitlistEntry { email: string; status: 'pending' | 'accepted' | 'rejected' | 'joined'; createdAt: number; decidedAt: number }
export type WaitlistFilter = WaitlistEntry['status'] | 'all'
export const adminWaitlist = (status: WaitlistFilter): Promise<{ entries: WaitlistEntry[]; registration: string; email: boolean }> => call('GET', `/v1/admin/waitlist?status=${status}`)
export const adminAccept = (email: string): Promise<{ ok: boolean; sent: boolean; link?: string; mailError?: boolean }> => call('POST', '/v1/admin/waitlist/accept', { email })
export const adminReject = (email: string): Promise<{ ok: boolean }> => call('POST', '/v1/admin/waitlist/reject', { email })

/** Server admin (ADMIN_USERS): invite codes made in Settings. The full code is only in the answer of `adminCreateInvite`. */
export interface InviteCode { id: string; prefix: string; note: string; maxUses: number; uses: number; createdBy: string; createdAt: number; expiresAt: number; revokedAt: number; active: boolean; usedBy: string[] }
export const adminInvites = (): Promise<{ codes: InviteCode[]; registration: string }> => call('GET', '/v1/admin/invites')
export const adminCreateInvite = (note: string, maxUses: number, expiresInDays: number): Promise<{ code: string; link?: string; invite: InviteCode }> => call('POST', '/v1/admin/invites', { note, maxUses, expiresInDays })
export const adminRevokeInvite = (id: string): Promise<{ ok: boolean }> => call('POST', '/v1/admin/invites/revoke', { id })
