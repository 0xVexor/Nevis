// Negative fixture: root-level intermediary module importing PWA presentation directly.
import { pwaTarget } from './pwa/target'
export const leakedFromRoot = pwaTarget
