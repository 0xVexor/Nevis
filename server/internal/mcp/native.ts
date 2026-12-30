// Helpers for work that is slow in goja. The Go engine (yjs.go) provides the native functions; without them (plain Node) the JS versions run.
import { b64urlDecode } from '../../../packages/protocol/src/index'

type Natives = { __nevisB64Decode?: (s: string) => ArrayBuffer; __nevisHash?: (s: string) => string }
const natives = globalThis as unknown as Natives

/** Strict base64url decoding, the same rules as `b64urlDecode`. */
export const decodeB64: (s: string) => Uint8Array = natives.__nevisB64Decode
  ? s => new Uint8Array(natives.__nevisB64Decode!(s))
  : b64urlDecode

/** A short content key of a payload (SHA-256 in Go). Without Go, the payload is its own key. */
export const contentKey: (s: string) => string = natives.__nevisHash ?? (s => s)

/** A map that drops the least recently used entries when their total cost is above `budget`. */
export class LruCache<V> {
  private readonly map = new Map<string, { value: V; cost: number }>()
  private total = 0
  private readonly budget: number
  constructor(budget: number) { this.budget = budget }

  get(key: string): V | undefined {
    const e = this.map.get(key)
    if (!e) return undefined
    this.map.delete(key)
    this.map.set(key, e)
    return e.value
  }

  set(key: string, value: V, cost: number): void {
    const old = this.map.get(key)
    if (old) { this.total -= old.cost; this.map.delete(key) }
    if (cost > this.budget) return
    this.map.set(key, { value, cost })
    this.total += cost
    for (const [k, e] of this.map) {
      if (this.total <= this.budget) break
      this.map.delete(k)
      this.total -= e.cost
    }
  }
}
