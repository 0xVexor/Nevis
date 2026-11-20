// In-memory store and bookkeeping: for tests, and as the reference of what a `SyncStore` must do.
import type { Bookkeeping, Core, LocalFile, SyncStateData, SyncStore } from './engine'

export class MemoryStore implements SyncStore {
  readonly files = new Map<string, Uint8Array>()
  accepts?: (path: string) => boolean
  readonly trashed: { path: string; bytes: Uint8Array; why: string }[] = []
  private mtimes = new Map<string, number>()
  private clock = 1
  private readonly core: Pick<Core, 'md5_hex'>
  constructor(core: Pick<Core, 'md5_hex'>) {
    this.core = core
  }
  put(path: string, bytes: Uint8Array | string) {
    this.files.set(path, typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes)
    this.mtimes.set(path, this.clock++)
  }
  text(path: string) {
    const b = this.files.get(path)
    return b ? new TextDecoder().decode(b) : undefined
  }
  async list() {
    return new Map<string, LocalFile>([...this.files].map(([p, b]) => [p, { md5: this.core.md5_hex(b), size: b.length, mtime: this.mtimes.get(p) ?? 0 }]))
  }
  async read(path: string) {
    return this.files.get(path) ?? null
  }
  async write(path: string, bytes: Uint8Array) {
    this.put(path, bytes)
  }
  async remove(path: string) {
    this.files.delete(path)
  }
  async trash(path: string, bytes: Uint8Array, why: 'conflict' | 'deleted-elsewhere') {
    this.trashed.push({ path, bytes, why })
  }
}

export class MemoryBookkeeping implements Bookkeeping {
  state: SyncStateData | null = null
  async load() {
    return this.state ? (JSON.parse(JSON.stringify(this.state)) as SyncStateData) : null
  }
  async save(s: SyncStateData) {
    this.state = JSON.parse(JSON.stringify(s))
  }
}
