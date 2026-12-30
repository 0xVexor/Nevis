// Negative & positive proofs that all architectural dependency rules are non-vacuous.
import { spawnSync } from 'node:child_process'

const bad = spawnSync('npx', ['depcruise', '--config', '.dependency-cruiser.cjs', 'tools/depcheck/fixtures', '--output-type', 'err'], { encoding: 'utf8' })
const out = bad.stdout + bad.stderr
const required = [
  'no-old-storage-or-sync',
  'web-must-not-import-pwa',
  'pwa-must-not-import-web',
  'shared-must-not-import-app-shells',
  'only-bootstrap-selects-app-shells',
]
const missing = required.filter(rule => !out.includes(rule))
const rootLeakCaught = out.includes('badRoot.ts') && out.includes('shared-must-not-import-app-shells')
if (bad.status === 0 || missing.length > 0 || !rootLeakCaught) {
  console.error('dependency rules did NOT catch all fixture violations. Missing:', missing, 'rootLeakCaught:', rootLeakCaught, '\n' + out)
  process.exit(1)
}

const good = spawnSync('npx', ['depcruise', '--config', '.dependency-cruiser.cjs', 'tools/depcheck/fixtures/valid', '--output-type', 'err'], { encoding: 'utf8' })
if (good.status !== 0) {
  console.error('valid shared fixture failed dependency check:\n' + good.stdout + good.stderr)
  process.exit(1)
}

console.log('dependency rules are not vacuous: refused (' + required.join(', ') + ', root intermediary leak) and accepted valid shared imports')
