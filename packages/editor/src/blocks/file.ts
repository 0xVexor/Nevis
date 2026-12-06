// The file block (SV 3, M9): a card with the file's name and size. Audio attachments also get an inline Nevis DS audio player
// backed by Web Audio (AudioContext.decodeAudioData) so playback works reliably across Web, Desktop, and iOS WKWebView.
import type { NodeViewRendererProps } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { FileBlock as FileSpec, isBlobHash } from '@nevis/schema'
import { formatSize, whenAvailable } from '../attachments'
import { optionsOf } from '../options'
import { S } from '../strings'

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

const WAVE_BARS = 38
const DEFAULT_PEAKS = Array.from({ length: WAVE_BARS }, (_, i) =>
  0.24 + 0.52 * Math.abs(Math.sin(i * 0.48 + 0.4) * Math.cos(i * 0.19))
)

const SPEEDS = [1, 1.25, 1.5, 2, 0.75]

const svgEl = (viewBox: string, inner: string, cls = ''): SVGSVGElement => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  el.setAttribute('viewBox', viewBox)
  el.setAttribute('fill', 'none')
  el.setAttribute('aria-hidden', 'true')
  if (cls) el.setAttribute('class', cls)
  el.innerHTML = inner
  return el
}

const ICON_WAVE = '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
const ICON_PLAY = '<path d="M8 5.5v13l10.5-6.5L8 5.5z" fill="currentColor"/>'
const ICON_PAUSE = '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>'
const ICON_DOWNLOAD = '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
const ICON_TRASH = '<path d="M5 7h14M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0l1 12a1 1 0 0 0 1 .9h6a1 1 0 0 0 1-.9L17 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
const ICON_BACK10 = '<path d="M9 14l-4-4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 10h8a5 5 0 1 1 0 10h-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
const ICON_FWD10 = '<path d="M15 14l4-4-4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 10h-8a5 5 0 1 0 0 10h2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'

function extractPeaks(buf: AudioBuffer): number[] {
  const ch = buf.getChannelData(0)
  const step = Math.max(1, Math.floor(ch.length / WAVE_BARS))
  const peaks: number[] = []
  let maxPeak = 0.01
  for (let i = 0; i < WAVE_BARS; i++) {
    const start = i * step
    const end = Math.min(ch.length, start + step)
    let peak = 0
    const stride = Math.max(1, Math.floor((end - start) / 48))
    for (let j = start; j < end; j += stride) {
      const v = Math.abs(ch[j] ?? 0)
      if (v > peak) peak = v
    }
    peaks.push(peak)
    if (peak > maxPeak) maxPeak = peak
  }
  return peaks.map(p => Math.max(0.16, Math.min(1, p / maxPeak)))
}

export const FileBlock = FileSpec.extend({
  addNodeView() {
    return ({ node, editor, getPos }: NodeViewRendererProps) => {
      let cur = node
      let here = false
      let stop: (() => void) | null = null
      let watching = ''
      let audioBlob: Blob | null = null
      let audioCtx: AudioContext | null = null
      let audioBuf: AudioBuffer | null = null
      let source: AudioBufferSourceNode | null = null
      let playing = false
      let offset = 0
      let startedAt = 0
      let speedIdx = 0
      let raf = 0

      const dom = document.createElement('div')
      dom.className = 'file-block'
      dom.contentEditable = 'false'

      const card = document.createElement('button')
      card.type = 'button'; card.className = 'file-card'; card.dataset.testid = 'file-card'
      const icon = document.createElement('span'); icon.className = 'file-icon'; icon.textContent = '📎'
      const text = document.createElement('span'); text.className = 'file-text'
      const nameEl = document.createElement('span'); nameEl.className = 'file-name'
      const meta = document.createElement('span'); meta.className = 'file-meta'
      text.append(nameEl, meta)
      card.append(icon, text)

      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'file-remove'; rm.textContent = S.remove
      const removeNode = () => {
        const pos = getPos()
        if (pos != null && editor.isEditable) editor.view.dispatch(editor.state.tr.delete(pos, pos + cur.nodeSize))
      }
      rm.onclick = removeNode

      const downloadFile = async () => {
        const hash = String(cur.attrs.blob)
        const port = optionsOf(editor).attachments
        const b = isBlobHash(hash) && port ? await port.open(hash, String(cur.attrs.mime)).catch(() => null) : null
        if (!b) { optionsOf(editor).notify?.(S.fileMissing); return }
        const url = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' }))
        const a = document.createElement('a')
        a.href = url; a.download = String(cur.attrs.name) || 'file'; a.rel = 'noopener'
        document.body.append(a); a.click(); a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
      }
      card.onclick = () => { void downloadFile() }

      // Unified DS Audio Player Card
      const audioCard = document.createElement('div')
      audioCard.className = 'file-audio-card'
      audioCard.hidden = true

      const head = document.createElement('div'); head.className = 'file-audio-head'
      const badge = document.createElement('div'); badge.className = 'file-audio-badge'
      badge.append(svgEl('0 0 24 24', ICON_WAVE))
      const info = document.createElement('div'); info.className = 'file-audio-info'
      const audioTitle = document.createElement('div'); audioTitle.className = 'file-audio-title'
      const audioMeta = document.createElement('div'); audioMeta.className = 'file-audio-meta'
      info.append(audioTitle, audioMeta)
      const actions = document.createElement('div'); actions.className = 'file-audio-actions'
      const dlBtn = document.createElement('button')
      dlBtn.type = 'button'; dlBtn.className = 'file-audio-iconbtn'; dlBtn.title = S.download
      dlBtn.setAttribute('aria-label', S.download)
      dlBtn.append(svgEl('0 0 24 24', ICON_DOWNLOAD))
      dlBtn.onclick = () => { void downloadFile() }
      const audioRmBtn = document.createElement('button')
      audioRmBtn.type = 'button'; audioRmBtn.className = 'file-audio-iconbtn is-danger'; audioRmBtn.title = S.remove
      audioRmBtn.setAttribute('aria-label', S.remove)
      audioRmBtn.append(svgEl('0 0 24 24', ICON_TRASH))
      audioRmBtn.onclick = removeNode
      actions.append(dlBtn, audioRmBtn)
      head.append(badge, info, actions)

      const waveBox = document.createElement('div'); waveBox.className = 'file-audio-wave-box'; waveBox.dir = 'ltr'
      const wave = document.createElement('div'); wave.className = 'file-audio-wave'; wave.setAttribute('role', 'slider')
      const bars: HTMLSpanElement[] = DEFAULT_PEAKS.map(p => {
        const b = document.createElement('span')
        b.className = 'file-audio-seg'
        b.style.height = `${Math.round(p * 100)}%`
        wave.append(b)
        return b
      })
      const times = document.createElement('div'); times.className = 'file-audio-times'; times.dir = 'ltr'
      const curTimeEl = document.createElement('span'); curTimeEl.textContent = '00:00'
      const durTimeEl = document.createElement('span'); durTimeEl.textContent = '00:00'
      times.append(curTimeEl, durTimeEl)
      waveBox.append(wave, times)

      const controls = document.createElement('div'); controls.className = 'file-audio-controls'; controls.dir = 'ltr'
      const speedBtn = document.createElement('button')
      speedBtn.type = 'button'; speedBtn.className = 'file-audio-speed'; speedBtn.textContent = '1×'
      speedBtn.setAttribute('aria-label', 'Playback speed')

      const backBtn = document.createElement('button')
      backBtn.type = 'button'; backBtn.className = 'file-audio-skip'
      backBtn.setAttribute('aria-label', '-10s')
      backBtn.append(svgEl('0 0 24 24', ICON_BACK10))
      const backLbl = document.createElement('span'); backLbl.textContent = '10s'; backBtn.append(backLbl)

      const playBtn = document.createElement('button')
      playBtn.type = 'button'; playBtn.className = 'file-audio-play'
      playBtn.setAttribute('aria-label', 'Play / Pause')
      const setPlayIcon = (isPlaying: boolean) => {
        playBtn.replaceChildren(svgEl('0 0 24 24', isPlaying ? ICON_PAUSE : ICON_PLAY))
      }
      setPlayIcon(false)

      const fwdBtn = document.createElement('button')
      fwdBtn.type = 'button'; fwdBtn.className = 'file-audio-skip'
      fwdBtn.setAttribute('aria-label', '+10s')
      const fwdLbl = document.createElement('span'); fwdLbl.textContent = '10s'; fwdBtn.append(fwdLbl)
      fwdBtn.append(svgEl('0 0 24 24', ICON_FWD10))

      const spacer = document.createElement('span'); spacer.className = 'file-audio-spacer'
      controls.append(speedBtn, backBtn, playBtn, fwdBtn, spacer)
      audioCard.append(head, waveBox, controls)

      dom.append(card, audioCard, rm)

      const rate = () => SPEEDS[speedIdx] ?? 1
      const currentPos = () => {
        if (!audioBuf) return offset
        if (!playing || !audioCtx) return Math.min(audioBuf.duration, offset)
        return Math.min(audioBuf.duration, offset + (audioCtx.currentTime - startedAt) * rate())
      }

      const paintProgress = (pos: number) => {
        const dur = audioBuf?.duration ?? 0
        const ratio = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0
        const activeCount = Math.round(ratio * bars.length)
        bars.forEach((b, i) => b.classList.toggle('is-played', i < activeCount))
        curTimeEl.textContent = fmtTime(pos)
        durTimeEl.textContent = dur > 0 ? fmtTime(dur) : '00:00'
      }

      const applyPeaks = (peaks: number[]) => {
        peaks.forEach((p, i) => {
          if (bars[i]) bars[i].style.height = `${Math.round(p * 100)}%`
        })
      }

      const ensureDecoded = async (): Promise<AudioBuffer | null> => {
        if (audioBuf) return audioBuf
        if (!audioBlob) return null
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        if (!Ctx) return null
        if (!audioCtx) audioCtx = new Ctx()
        const ab = await audioBlob.arrayBuffer()
        audioBuf = await audioCtx.decodeAudioData(ab.slice(0))
        applyPeaks(extractPeaks(audioBuf))
        paintProgress(offset)
        updateMetaText()
        return audioBuf
      }

      const stopAudio = (resetOffset = false) => {
        cancelAnimationFrame(raf); raf = 0
        if (playing) offset = currentPos()
        if (source) {
          source.onended = null
          try { source.stop() } catch { /* already stopped */ }
          source.disconnect()
          source = null
        }
        playing = false
        if (resetOffset) offset = 0
        setPlayIcon(false)
        audioCard.classList.remove('is-playing')
        paintProgress(offset)
      }

      const releaseAudio = () => {
        stopAudio(true)
        audioBuf = null
        audioBlob = null
        applyPeaks(DEFAULT_PEAKS)
        if (audioCtx) { void audioCtx.close().catch(() => undefined); audioCtx = null }
        audioCard.hidden = true
      }

      const tick = () => {
        if (!playing || !audioCtx || !audioBuf) return
        const pos = currentPos()
        paintProgress(pos)
        if (pos >= audioBuf.duration) { stopAudio(true); return }
        raf = requestAnimationFrame(tick)
      }

      const startFrom = async (startOffset: number) => {
        const buf = await ensureDecoded()
        if (!buf || !audioCtx) return
        if (audioCtx.state === 'suspended') await audioCtx.resume()
        stopAudio(false)
        offset = Math.max(0, Math.min(startOffset, buf.duration))
        const src = audioCtx.createBufferSource()
        src.buffer = buf
        src.playbackRate.value = rate()
        src.connect(audioCtx.destination)
        src.onended = () => {
          if (source === src) stopAudio(true)
        }
        source = src
        startedAt = audioCtx.currentTime
        playing = true
        setPlayIcon(true)
        audioCard.classList.add('is-playing')
        src.start(0, offset)
        raf = requestAnimationFrame(tick)
      }

      playBtn.onclick = () => {
        if (playing) stopAudio(false)
        else void startFrom(offset).catch(() => optionsOf(editor).notify?.('Could not play audio'))
      }

      const seekBy = (deltaSec: number) => {
        void ensureDecoded().then(buf => {
          if (!buf) return
          const target = Math.max(0, Math.min(buf.duration, currentPos() + deltaSec))
          if (playing) void startFrom(target)
          else { offset = target; paintProgress(offset) }
        }).catch(() => undefined)
      }

      backBtn.onclick = () => seekBy(-10)
      fwdBtn.onclick = () => seekBy(10)

      speedBtn.onclick = () => {
        const pos = currentPos()
        speedIdx = (speedIdx + 1) % SPEEDS.length
        const r = rate()
        speedBtn.textContent = `${r}×`
        if (playing) void startFrom(pos)
      }

      let scrubbing = false
      const scrubFromClientX = (clientX: number) => {
        if (!audioBuf) return
        const rect = wave.getBoundingClientRect()
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
        const target = ratio * audioBuf.duration
        if (playing) void startFrom(target)
        else { offset = target; paintProgress(offset) }
      }
      wave.onpointerdown = e => {
        if (!audioBuf) { void ensureDecoded().catch(() => undefined); return }
        scrubbing = true
        wave.setPointerCapture(e.pointerId)
        scrubFromClientX(e.clientX)
      }
      wave.onpointermove = e => { if (scrubbing) scrubFromClientX(e.clientX) }
      wave.onpointerup = e => {
        if (!scrubbing) return
        scrubbing = false
        try { wave.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
      }

      const updateMetaText = () => {
        const sizeLabel = formatSize(Number(cur.attrs.size))
        const dur = audioBuf?.duration ? ` · ${fmtTime(audioBuf.duration)}` : ''
        audioMeta.textContent = here ? `${sizeLabel}${dur}` : `${sizeLabel} · ${S.fileMissing}`
      }

      const draw = () => {
        const a = cur.attrs
        const mime = String(a.mime)
        const isAudio = mime.startsWith('audio/')
        dom.classList.toggle('file-block--audio', isAudio)
        const fileName = String(a.name) || S.file
        nameEl.textContent = fileName
        meta.textContent = here ? `${formatSize(Number(a.size))} · ${S.download}` : `${formatSize(Number(a.size))} · ${S.fileMissing}`
        audioTitle.textContent = fileName
        updateMetaText()
        dom.dataset.state = here ? 'ready' : 'missing'

        card.hidden = isAudio
        rm.hidden = isAudio || !editor.isEditable
        audioRmBtn.hidden = !editor.isEditable
        audioCard.hidden = !isAudio
        const canPlay = isAudio && here && !!audioBlob
        playBtn.disabled = !canPlay
        backBtn.disabled = !canPlay
        fwdBtn.disabled = !canPlay

        const hash = String(a.blob)
        if (watching !== hash) {
          stop?.(); releaseAudio(); here = false; watching = hash
          stop = isBlobHash(hash) ? whenAvailable(editor, hash, mime, bytes => {
            here = true
            if (isAudio) {
              audioBlob = bytes
              void ensureDecoded().catch(() => undefined)
            }
            draw()
          }, () => { if (here) { here = false; releaseAudio(); draw() } }) : null
        }
      }

      draw()
      return {
        dom,
        update: (n: PMNode) => { if (n.type !== cur.type) return false; cur = n; draw(); return true },
        destroy: () => { stop?.(); releaseAudio() },
        stopEvent: (e: Event) => (e.target as HTMLElement).closest('button, .file-audio-card') !== null,
        ignoreMutation: () => true,
      }
    }
  },
})
