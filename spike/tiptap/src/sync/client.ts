// The calls the settings page makes to the app's sync. Desktop only: the browser version has no sync.
// Errors arrive as the backend's codes (`AUTH:unauthorized`, `HUB:username_taken`, `NETWORK:...`); `syncError` makes text of them.
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '../db'
import { t } from '../i18n'
import { explain } from '../vaultErrors'

/** The desktop app's backend, or the browser's own (src/websync) when there is no desktop shell. */
const call = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => (isTauri ? invoke<T>(cmd, args) : import('../websync/commands').then(m => m.run<T>(cmd, args)))

export type SyncState = 'off' | 'idle' | 'pending' | 'syncing' | 'paused' | 'error' | 'offline'

export interface SyncStatus {
  signedIn: boolean
  username: string | null
  server: string
  defaultServer: string
  /** sync is switched on for the open workspace */
  syncOn: boolean
  state: SyncState
  lastAt: number
  error: string
  /** why it is paused: SIGNED_OUT | NEEDS_CONFIRM (then `error` is the number of held deletions) | VAULT_MISSING | VAULT_MISMATCH | CLOUD_GONE | ACCOUNT_CHANGED (then `error` is the `user@server` the workspace syncs with) */
  reason: string
  /** id of the open workspace (null when none is open) */
  vaultId?: string | null
  /** names the sync cannot carry (it leaves those files alone) */
  skippedPaths?: string[]
}

/** A deletion the sync holds back until the person confirms it. `side`: where the file is gone. `base_md5` binds the confirmation to what was shown. */
export interface HeldDelete {
  path: string
  side: 'local' | 'remote'
  base_md5: string
}

export interface ServerHealth {
  name?: string
  /** open | invite | closed */
  registration?: string
}

export interface Device {
  id: string
  name: string
  last_seen?: number | null
  current?: boolean
}

export interface AccountInfo {
  user?: { username?: string }
  devices?: Device[]
  quota?: { used?: number; limit?: number }
  vaults?: number
}

export interface ServerVault {
  id: string
  name: string
  files?: number
  bytes?: number
}

export interface TrashedVault extends ServerVault {
  /** when it went to the server's trash (seconds since the epoch) */
  deletedAt?: number | null
}

export const accountStatus = () => call<SyncStatus>('account_status')
export const serverHealth = (server: string) => call<ServerHealth>('server_health', { server })
export const accountRegister = (server: string, username: string, password: string, invite: string) => call<string>('account_register', { server, username, password, invite })
export const accountLogin = (server: string, username: string, password: string) => call<void>('account_login', { server, username, password })
export const accountRecover = (server: string, username: string, recoveryKey: string, newPassword: string) => call<string>('account_recover', { server, username, recoveryKey, newPassword })
export const accountLogout = () => call<void>('account_logout')
export const accountInfo = () => call<AccountInfo>('account_info')
export const accountRevokeDevice = (id: string) => call<void>('account_revoke_device', { id })
export const accountChangePassword = (oldPassword: string, newPassword: string) => call<void>('account_change_password', { oldPassword, newPassword })
export const accountNewRecoveryKey = (password: string) => call<string>('account_new_recovery_key', { password })
export const saveTextFile = (path: string, text: string) => call<void>('save_text_file', { path, text })
/** Asks where to save the recovery key and writes it there. False when the person closed the dialog. */
export async function saveRecoveryKeyFile(username: string, keyText: string): Promise<boolean> {
  if (!isTauri) {
    const url = URL.createObjectURL(new Blob([`Nevis recovery key\nUser: ${username}\nKey: ${keyText}\n`], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'nevis-recovery-key.txt' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return true
  }
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: 'nevis-recovery-key.txt', filters: [{ name: 'TXT', extensions: ['txt'] }] })
  if (!path) return false
  await saveTextFile(path, `Nevis recovery key\nUser: ${username}\nKey: ${keyText}\n`)
  return true
}
export const syncSet = (on: boolean) => call<void>('sync_set', { on })
/** The server copy of the open workspace is gone: sends the local files to the server again and keeps syncing. */
export const syncReupload = () => call<void>('sync_reupload')
/** The workspace syncs with another account than the signed-in one: sends it to the signed-in account (everything goes up, nothing is deleted). */
export const syncAcceptAccount = () => call<void>('sync_accept_account')
/** `user@https://server` as shown to people: without the scheme. */
export const accountShown = (label: string) => label.replace('@https://', '@')
/** The account the signed-in person is, as `user@server`. */
export const signedInShown = (s: { username: string | null; server: string }) => accountShown(`${s.username ?? ''}@${s.server}`)
export const syncNow = () => call<void>('sync_now')
export const syncHeld = () => call<HeldDelete[]>('sync_held')
/** Confirms exactly the list the person was shown. */
export const syncConfirm = (items: HeldDelete[]) =>
  // an empty list means the held list was not loaded (an older state): confirm what is planned, as before, instead of nothing
  call<void>('sync_confirm', { items: items.length > 0 ? items : null })
export const cloudTrashed = () => call<TrashedVault[]>('cloud_trashed')
export const cloudRestore = (id: string) => call<void>('cloud_restore', { id })
/** Moves a workspace to the server's trash. True when that was the open one and its sync on this device was turned off. */
export const cloudDelete = (id: string) => call<boolean>('cloud_delete', { id })
/** Removes a workspace in the server's trash for good (the signed-in device is enough). True when that was the open one and its sync on this device was turned off. */
export const cloudPurge = (id: string) => call<boolean>('cloud_purge', { id })
export const accountDelete = (password: string) => call<number>('account_delete', { password })
export const cloudVaults = () => call<ServerVault[]>('cloud_vaults')
export const cloudDownload = (id: string, name: string, parent: string) => call<void>('cloud_download', { id, name, parent })

export const formatBytes = (n = 0) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0) + ' MB')

/** A message for the person from an error of the sync backend. Unknown codes are shown as they are, without the technical lines. */
export function syncError(e: unknown): string {
  const raw = String(e)
  const code = raw.split('\n')[0].replace(/^Error:\s*/, '')
  const known: Record<string, string> = {
    'AUTH:unauthorized': t('You are signed out of the server. Sign in again.'),
    'AUTH:signed_out': t('You are signed out of the server. Sign in again.'),
    'HUB:bad_credentials': t('The user name or password is wrong.'),
    'HUB:username_taken': t('This user name is taken.'),
    'HUB:bad_username': t('Use 3 to 32 letters, digits, dots, dashes or underscores for the user name.'),
    'HUB:weak_password': t('The password is too short or too weak.'),
    'HUB:registration_closed': t('This server does not take new accounts.'),
    'HUB:bad_invite': t('The invite code is wrong.'),
    'HUB:upgrade_required': t('This workspace needs a newer version of Nevis. Update the app to keep syncing.'),
    'HUB:vault_not_migrated': t('This workspace was made by an older version of Nevis. Open it once in the desktop app after updating, then it can sync here.'),
    'HUB:network': t('The server cannot be reached. Check the address and your connection.'),
    'HUB:invite_used': t('This invite code has been used up.'),
    'HUB:bad_recovery_key': t('The recovery key is wrong.'),
    'HUB:rate_limited': t('Too many attempts. Wait a little and try again.'),
    'HUB:quota_exceeded': t('The storage of this account on the server is full.'),
    'HUB:not_nevis': t('This address answers, but it is not a Nevis sync server.'),
    'HUB:insecure_server': t('Use an https:// address. Plain http:// works only for this computer.'),
    'HUB:not_in_trash': t('This workspace is not in the server trash.'),
    'HUB:vault_deleted': t('This workspace is in the server trash. Restore it from there, then sync again.'),
    'HUB:no_such_vault': t('This workspace is not on the server (any more).'),
    'HUB:bad_server': t('This server address is not valid.'),
  }
  if (known[code]) return known[code]
  if (code.startsWith('NETWORK:')) return t('The server cannot be reached. Check the address and your connection.')
  if (code.startsWith('HUB:http_')) return t('The server answered with an error ({code}).').replace('{code}', code.slice('HUB:http_'.length))
  return explain(code)
}

/** Like `syncError`, for a dialog that asks for the account password again: there a rejected password is just a wrong password. */
export function passwordError(e: unknown): string {
  const code = String(e).split('\n')[0].replace(/^Error:\s*/, '')
  return code === 'HUB:bad_credentials' ? t('The password is wrong.') : syncError(e)
}

/** Like `syncError`, for a purge: a server that still asks for the password answers with a rejected one. */
export function purgeError(e: unknown): string {
  const code = String(e).split('\n')[0].replace(/^Error:\s*/, '')
  return code === 'HUB:bad_credentials' ? t('This server still asks for the password. Update the server.') : syncError(e)
}
