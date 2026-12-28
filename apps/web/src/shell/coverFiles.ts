// Image covers are stored in the workspace's attachment store (`SyncRuntime.attachments`).
// Wired by `useWorkspaceController` (Web & PWA) and `apps/ios/Engine/workspace.ts` (Native iOS).

export interface CoverFiles {
  put: (file: File) => Promise<string>
  open: (id: string) => Promise<Blob | null>
  subscribe?: (cb: () => void) => () => void
  maxBytes?: number
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|heic|heif|bmp|svg)$/i
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024

let files: CoverFiles | null = null
const readyListeners = new Set<() => void>()

export const setCoverFiles = (f: CoverFiles | null) => {
  files = f
  for (const cb of [...readyListeners]) cb()
}

export function validateCoverImage(file: File): string | null {
  if (!file || file.size === 0) return 'Please choose a valid image file.'
  const max = files?.maxBytes ?? DEFAULT_MAX_BYTES
  if (file.size > max) return 'This image is too large to upload.'
  const mime = (file.type || '').toLowerCase()
  const okMime = mime.startsWith('image/')
  const okExt = IMAGE_EXT_RE.test(file.name || '')
  if (!okMime && !okExt) return 'Unsupported image format. Choose PNG, JPG, WebP, or HEIC.'
  return null
}

export async function putFile(file: File): Promise<string> {
  if (!files) throw new Error('Attachments are not available.')
  const err = validateCoverImage(file)
  if (err) throw new Error(err)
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
