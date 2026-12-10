if (typeof (globalThis as any).crypto === 'undefined') {
  ;(globalThis as any).crypto = {
    getRandomValues(arr: Uint8Array) {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256)
      return arr
    },
  }
}

// Polyfill minimal TextEncoder/TextDecoder for goja if absent.
if (typeof (globalThis as any).TextEncoder === 'undefined') {
  ;(globalThis as any).TextEncoder = class {
    encode(str: string): Uint8Array {
      const out: number[] = []
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i)
        if (c < 0x80) {
          out.push(c)
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(++i)
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
        }
      }
      return new Uint8Array(out)
    }
  }
}

if (typeof (globalThis as any).TextDecoder === 'undefined') {
  ;(globalThis as any).TextDecoder = class {
    decode(bytes: Uint8Array): string {
      let out = ''
      for (let i = 0; i < bytes.length; ) {
        const b = bytes[i++]!
        if (b < 0x80) {
          out += String.fromCharCode(b)
        } else if (b < 0xe0) {
          out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++]! & 0x3f))
        } else if (b < 0xf0) {
          out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f))
        } else {
          const cp = ((b & 0x07) << 18) | ((bytes[i++]! & 0x3f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f)
          const off = cp - 0x10000
          out += String.fromCharCode(0xd800 + (off >> 10), 0xdc00 + (off & 0x3ff))
        }
      }
      return out
    }
  }
}
