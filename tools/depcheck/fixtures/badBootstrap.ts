// Negative fixture: non-bootstrap module attempting to import AppBootstrap directly.
import { bootstrapTarget } from './bootstrap/AppBootstrap'
export const leakedBootstrap = bootstrapTarget
