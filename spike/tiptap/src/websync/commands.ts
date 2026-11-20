// The sync commands of the desktop app (`invoke('account_login', ...)` and the rest, see src/sync/client.ts) answered by
// the web runtime, so the sign-in, settings and onboarding screens work in the browser unchanged.
import type { Core } from './engine'
import { WebSync } from './runtime'
import { publishDocumentChange } from '../platform/documents/changes'

let instance: Promise<WebSync> | null = null

export async function loadCore(): Promise<Core> {
  // built by scripts/build-wasm.sh (`npm run build:wasm`)
  // @ts-ignore the glue is generated
  const glue = await import('../../wasm-out/web/nevis_wasm.js')
  await glue.default()
  return glue as unknown as Core
}

export function webSync(): Promise<WebSync> {
  return (instance ??= (async () => {
    const [core, { db }] = await Promise.all([loadCore(), import('../db')])
    const s = new WebSync({
      core,
      main: db,
      origin: location.origin,
      deviceName: 'Web browser',
      onApplied: w => {
        if (w.pages) publishDocumentChange()
        if (w.records.length && typeof BroadcastChannel !== 'undefined') {
          const c = new BroadcastChannel('nevis-database')
          c.postMessage({ changed: w.records.map(r => ({ recordKind: r.kind, id: r.id })) })
          c.close()
        }
        if (w.kv.length) window.dispatchEvent(new CustomEvent('nevis-kv-synced', { detail: w.kv }))
      },
    })
    await s.ready
    return s
  })())
}

type Args = Record<string, unknown>
const str = (a: Args | undefined, k: string) => String(a?.[k] ?? '')

export async function run<T>(cmd: string, a?: Args): Promise<T> {
  const s = await webSync()
  const out = await (async (): Promise<unknown> => {
    switch (cmd) {
      case 'account_status': return s.current()
      case 'server_health': return s.serverHealth(str(a, 'server'))
      case 'account_register': return s.register(str(a, 'server'), str(a, 'username'), str(a, 'password'), str(a, 'invite'))
      case 'account_login': return s.login(str(a, 'server'), str(a, 'username'), str(a, 'password'))
      case 'account_recover': return s.recover(str(a, 'server'), str(a, 'username'), str(a, 'recoveryKey'), str(a, 'newPassword'))
      case 'account_logout': return s.logout()
      case 'account_info': return s.info()
      case 'account_revoke_device': return s.revokeDevice(str(a, 'id'))
      case 'account_change_password': return s.changePassword(str(a, 'oldPassword'), str(a, 'newPassword'))
      case 'account_new_recovery_key': return s.newRecoveryKey(str(a, 'password'))
      case 'account_delete': return s.deleteAccount(str(a, 'password'))
      case 'sync_set': return s.setSync(a?.on === true)
      case 'sync_reupload':
      case 'sync_accept_account': return s.resetBookkeeping()
      case 'sync_now': return s.now()
      case 'sync_held': return s.heldDeletes()
      case 'sync_confirm': return s.confirmHeld()
      case 'cloud_vaults': return (await s.vaults()).map(v => ({ id: v.id, name: v.name, files: v.files, bytes: v.bytes }))
      case 'cloud_trashed': return (await s.vaults(true)).map(v => ({ id: v.id, name: v.name, files: v.files, bytes: v.bytes, deletedAt: v.deleted_at ?? null }))
      case 'cloud_restore': return s.restoreVault(str(a, 'id'))
      case 'cloud_delete': return s.deleteVault(str(a, 'id'))
      case 'cloud_purge': return s.purgeVault(str(a, 'id'))
      case 'cloud_download': return s.connect(str(a, 'id'), str(a, 'name'))
      default: throw new Error(`WEB:unsupported:${cmd}`)
    }
  })()
  return out as T
}
