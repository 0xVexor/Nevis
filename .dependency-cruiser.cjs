// Architecture rules (docs/ROADMAP.md & docs/pwa.md):
// 1. The app talks to the core through @nevis/core, never old storage/sync code.
// 2. Device settings never reach the synced outbox.
// 3. Browser Web (web/) and Installed PWA (pwa/) presentation shells are strictly isolated from each other
//    and cannot be imported back by shared/installation/legacy shared directories.
// `pnpm check` runs this and proves none of the rules are vacuous (tools/depcheck/test.mjs).
const APP = '^(apps/web/src|tools/depcheck/fixtures)/'
module.exports = {
  forbidden: [
    {
      name: 'no-old-storage-or-sync',
      comment: 'No module of the old app\'s data layer (store, repo, db, kvStore, saveWorkspace, attachments, sync, backup, conflict, vault): the app uses @nevis/core.',
      severity: 'error',
      from: { path: APP },
      to: { path: '(^|/)(store|repo|db|kvStore|saveWorkspace|attachments|websync|autobackup|vaults?|conflict|backup)(/|\\.(ts|tsx|mjs|js)$)', pathNot: '(^|/)packages/' },
    },
    {
      name: 'no-import-from-the-old-repository',
      comment: 'Nothing is imported from the old repository (a copy is made, adapted and owned here).',
      severity: 'error',
      from: { path: APP },
      to: { path: '(^|/)Nevis/spike/' },
    },
    {
      name: 'device-settings-never-reach-the-outbox',
      comment: 'Device settings (theme, font size, sidebar width...) are local to the device (ADR-0002): the module that holds them must not be able to write to the synced log.',
      severity: 'error',
      from: { path: '(^|/)deviceSettings\\.(ts|tsx)$' },
      to: { path: '(^|/)(packages/core|node_modules/@nevis/core)(/|$)' },
    },
    {
      name: 'web-must-not-import-pwa',
      comment: 'Browser Web presentation must never depend on Installed PWA presentation components.',
      severity: 'error',
      from: { path: APP + 'web/' },
      to: { path: APP + 'pwa/' },
    },
    {
      name: 'pwa-must-not-import-web',
      comment: 'Installed PWA presentation must never depend on Browser Web presentation components.',
      severity: 'error',
      from: { path: APP + 'pwa/' },
      to: { path: APP + 'web/' },
    },
    {
      name: 'shared-must-not-import-app-shells',
      comment: 'No module outside bootstrap/, web/, or pwa/ (including shared/, installation/, legacy directories, and root-level modules) may import Web or PWA presentation shells.',
      severity: 'error',
      from: { path: APP, pathNot: APP + '(bootstrap|web|pwa)/' },
      to: { path: APP + '(web|pwa)/' },
    },
    {
      name: 'only-bootstrap-selects-app-shells',
      comment: 'Only main.tsx and bootstrap/ may import AppBootstrap.',
      severity: 'error',
      from: { path: APP, pathNot: APP + '(main\\.tsx|bootstrap/)' },
      to: { path: APP + 'bootstrap/AppBootstrap' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: { doNotFollow: { path: 'node_modules' }, tsConfig: { fileName: 'apps/web/tsconfig.json' }, enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] } },
}
