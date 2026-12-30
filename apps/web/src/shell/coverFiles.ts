// Image covers are stored in the workspace's attachment store (`SyncRuntime.attachments`).
// Wired by `useWorkspaceController` (Web & PWA) and `apps/ios/Engine/workspace.ts` (Native iOS).

export interface CoverFiles {
  put: (file: File) => Promise<string>
  open: (id: string) => Promise<Blob | null>
  subscribe?: (cb: () => void) => () => void
  maxBytes?: number
}

const RASTER_EXT_RE = /\.(png|jpe?g|webp|gif|avif|heic|heif|bmp)$/i
const RASTER_MIME_RE = /^image\/(png|jpe?g|webp|gif|avif|heic|heif|heic-sequence|heif-sequence|bmp|x-ms-bmp)$/i
const HEIC_EXT_RE = /\.(heic|heif)$/i
const HEIC_MIME_RE = /^image\/(heic|heif|heic-sequence|heif-sequence)$/i
const SVG_EXT_RE = /\.svgz?$/i
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024
const DECODE_TIMEOUT_MS = 12_000

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_IEND = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]

let files: CoverFiles | null = null
const readyListeners = new Set<() => void>()

export const setCoverFiles = (f: CoverFiles | null) => {
  files = f
  for (const cb of [...readyListeners]) cb()
}

export function isHeicImage(file: Pick<File, 'name' | 'type'>): boolean {
  const mime = (file.type || '').toLowerCase().trim()
  return HEIC_MIME_RE.test(mime) || HEIC_EXT_RE.test(file.name || '')
}

export function validateCoverImage(file: File): string | null {
  if (!file || file.size === 0) return 'Please choose a valid image file.'
  const max = files?.maxBytes ?? DEFAULT_MAX_BYTES
  if (file.size > max) return 'This image is too large to upload.'
  const mime = (file.type || '').toLowerCase().trim()
  const name = file.name || ''
  if (mime === 'image/svg+xml' || SVG_EXT_RE.test(name)) {
    return 'Unsupported image format. Choose PNG, JPG, WebP, or HEIC.'
  }
  const okMime = RASTER_MIME_RE.test(mime)
  const okExt = RASTER_EXT_RE.test(name)
  if (!okMime && !okExt) return 'Unsupported image format. Choose PNG, JPG, WebP, or HEIC.'
  return null
}

function startsWithBytes(buf: Uint8Array, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false
  }
  return true
}

function containsBytes(buf: Uint8Array, needle: number[]): boolean {
  if (buf.length < needle.length) return false
  outer: for (let i = 0; i <= buf.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (buf[i + j] !== needle[j]) continue outer
    }
    return true
  }
  return false
}

async function readSlice(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  const slice = blob.slice(Math.max(0, start), Math.min(blob.size, end))
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer())
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(new Error('Could not read image bytes.'))
    reader.readAsArrayBuffer(slice)
  })
}

/**
 * Verifies container magic bytes and end-of-stream markers to reject disguised,
 * corrupted, or truncated images (including truncated JPEGs that browsers may partially render).
 */
export async function validateCoverImageBytes(file: File): Promise<string | null> {
  const syncErr = validateCoverImage(file)
  if (syncErr) return syncErr

  const head = await readSlice(file, 0, 32)
  const tail = await readSlice(file, Math.max(0, file.size - 64), file.size)

  // Reject disguised SVG / XML / HTML payloads regardless of filename or MIME type.
  const headAscii = new TextDecoder('latin1').decode(head).trimStart().toLowerCase()
  if (headAscii.startsWith('<svg') || headAscii.startsWith('<?xml') || headAscii.startsWith('<!doctype') || headAscii.startsWith('<html')) {
    return 'Unsupported image format. Choose PNG, JPG, WebP, or HEIC.'
  }

  const mime = (file.type || '').toLowerCase().trim()
  const name = (file.name || '').toLowerCase()
  const isPng = startsWithBytes(head, PNG_SIG)
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
  const isWebp = startsWithBytes(head, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(head, [0x57, 0x45, 0x42, 0x50], 8)
  const isGif = startsWithBytes(head, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || startsWithBytes(head, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  const isBmp = head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d
  const isIsoBmff = startsWithBytes(head, [0x66, 0x74, 0x79, 0x70], 4) // AVIF / HEIC / HEIF

  if (!isPng && !isJpeg && !isWebp && !isGif && !isBmp && !isIsoBmff) {
    return 'This image file is corrupted or unsupported. Please choose another image.'
  }

  // PNG must be complete through the IEND chunk + CRC.
  if (isPng) {
    if (file.size < 33 || !containsBytes(tail, PNG_IEND)) {
      return 'This image file is corrupted or unsupported. Please choose another image.'
    }
  }

  // JPEG must terminate with an EOI marker (0xFF 0xD9) — catches truncated JPEGs cleanly.
  if (isJpeg) {
    let end = tail.length
    while (end > 0 && tail[end - 1] === 0x00) end--
    if (file.size < 16 || end < 2 || tail[end - 2] !== 0xff || tail[end - 1] !== 0xd9) {
      return 'This image file is corrupted or unsupported. Please choose another image.'
    }
  }

  // Reject mismatched HEIC header claims if file has too few bytes to contain an actual image.
  if (isIsoBmff && file.size < 32 && (isHeicImage(file) || mime === 'image/avif' || name.endsWith('.avif'))) {
    return isHeicImage(file)
      ? 'This HEIC image is not supported by this browser. Try PNG, JPG, or WebP.'
      : 'This image file is corrupted or unsupported. Please choose another image.'
  }

  return null
}

/**
 * Decodes the image through the browser's image decoder, requiring valid non-zero
 * intrinsic dimensions and always cleaning up temporary object URLs and DOM references.
 */
export async function decodeCoverImage(file: File): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('This image file is corrupted or unsupported. Please choose another image.')
  }
  const decodeErr = () =>
    new Error(
      isHeicImage(file)
        ? 'This HEIC image is not supported by this browser. Try PNG, JPG, or WebP.'
        : 'This image file is corrupted or unsupported. Please choose another image.',
    )

  const url = URL.createObjectURL(file)
  const img = new Image()
  let timer: number | undefined
  try {
    const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      let settled = false
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        if (timer !== undefined) window.clearTimeout(timer)
        img.onload = null
        img.onerror = null
        fn()
      }

      timer = window.setTimeout(() => finish(() => reject(decodeErr())), DECODE_TIMEOUT_MS)

      img.onload = () => {
        const verify = () => {
          const w = img.naturalWidth
          const h = img.naturalHeight
          if (img.complete && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
            finish(() => resolve({ width: w, height: h }))
          } else {
            finish(() => reject(decodeErr()))
          }
        }
        if (typeof img.decode === 'function') {
          void img.decode().then(verify, () => finish(() => reject(decodeErr())))
        } else {
          verify()
        }
      }

      img.onerror = () => finish(() => reject(decodeErr()))
      img.decoding = 'async'
      img.src = url
    })
    return dims
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
    img.onload = null
    img.onerror = null
    img.src = ''
    URL.revokeObjectURL(url)
  }
}

/** Full synchronous + byte-level + browser decodability validation before persisting a cover image. */
export async function validateAndDecodeCoverImage(file: File): Promise<{ width: number; height: number }> {
  const bytesErr = await validateCoverImageBytes(file)
  if (bytesErr) throw new Error(bytesErr)
  return decodeCoverImage(file)
}

export async function putFile(file: File, isStillCurrent?: () => boolean): Promise<string> {
  if (!files) throw new Error('Attachments are not available.')
  await validateAndDecodeCoverImage(file)
  if (isStillCurrent && !isStillCurrent()) return ''
  return files.put(file)
}

export async function loadCoverBlobUrl(id: string): Promise<{ url: string; release: () => void } | null> {
  if (!files || !id) return null
  const blob = await files.open(id)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  let released = false
  return {
    url,
    release: () => {
      if (released) return
      released = true
      URL.revokeObjectURL(url)
    },
  }
}

export function subscribeCoverFiles(cb: () => void): () => void {
  readyListeners.add(cb)
  let unsubInner: (() => void) | null = files?.subscribe ? files.subscribe(cb) : null
  const onStoreChange = () => {
    unsubInner?.()
    unsubInner = files?.subscribe ? files.subscribe(cb) : null
    cb()
  }
  readyListeners.delete(cb)
  readyListeners.add(onStoreChange)
  return () => {
    readyListeners.delete(onStoreChange)
    unsubInner?.()
  }
}

/** Opens the system file picker for cover images, resolving cleanly to [] on cancel. */
export function pickFiles(accept: string): Promise<File[]> {
  return new Promise(ok => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.cssText = 'position:fixed;inset:-9999px;opacity:0;pointer-events:none'
    let settled = false
    const finish = (list: File[]) => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', onFocus)
      input.remove()
      ok(list)
    }
    const onFocus = () => {
      // Safari/iOS WebKit may not always fire `cancel`; settle cleanly if no file was chosen.
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) finish([])
      }, 350)
    }
    input.onchange = () => finish([...(input.files ?? [])])
    input.oncancel = () => finish([])
    window.addEventListener('focus', onFocus)
    document.body.append(input)
    input.click()
  })
}
