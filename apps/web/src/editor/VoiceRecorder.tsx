import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { attachFiles } from '@nevis/editor'
import { Button, Icon } from '../ds'
import { t } from '../i18n'

const pickMime = (): string => {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported(m)) return m
  }
  return ''
}

const fmtSec = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

const LEVEL_BARS = 24
const IDLE_LEVELS = Array.from({ length: LEVEL_BARS }, () => 0.16)

/** Design-system inline voice recorder card with live level meter, Pause/Resume, Save, and Cancel. */
export function VoiceRecorder({ editor, onSaveFile, onDone, onError }: {
  editor?: Editor
  onSaveFile?: (file: File) => Promise<void>
  onDone: () => void
  onError: (msg: string) => void
}) {
  const [seconds, setSeconds] = useState(0)
  const [paused, setPaused] = useState(false)
  const [saving, setSaving] = useState(false)
  const [levels, setLevels] = useState<number[]>(IDLE_LEVELS)
  const recRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const saveOnStopRef = useRef(false)
  const pausedRef = useRef(false)
  pausedRef.current = paused
  const cbRef = useRef({ editor, onSaveFile, onDone, onError })
  cbRef.current = { editor, onSaveFile, onDone, onError }

  useEffect(() => {
    let alive = true
    let timer = 0
    let meterTimer = 0
    let meterCtx: AudioContext | null = null
    let meterStream: MediaStream | null = null
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        cbRef.current.onError(t('Voice recording is not supported in this browser.'))
        cbRef.current.onDone()
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (!alive) { stream.getTracks().forEach(tr => tr.stop()); return }
        streamRef.current = stream

        try {
          const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
          if (Ctx) {
            meterStream = stream.clone()
            meterCtx = new Ctx()
            if (meterCtx.state === 'suspended') void meterCtx.resume().catch(() => undefined)
            const src = meterCtx.createMediaStreamSource(meterStream)
            const analyser = meterCtx.createAnalyser()
            analyser.fftSize = 64
            src.connect(analyser)
            const buf = new Uint8Array(analyser.frequencyBinCount)
            meterTimer = window.setInterval(() => {
              if (!alive || pausedRef.current) return
              analyser.getByteFrequencyData(buf)
              const avg = buf.reduce((acc, v) => acc + v, 0) / Math.max(1, buf.length)
              const level = Math.max(0.16, Math.min(1, avg / 80))
              setLevels(prev => [...prev.slice(1), level])
            }, 90)
          }
        } catch { /* meter optional */ }

        const mime = pickMime()
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
        recRef.current = rec
        chunksRef.current = []
        rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data) }
        rec.onerror = () => {
          if (!alive) return
          setSaving(false)
          cbRef.current.onError(t('Microphone access was denied or unavailable.'))
          cbRef.current.onDone()
        }
        rec.onstop = () => {
          window.clearInterval(timer)
          window.clearInterval(meterTimer)
          if (meterCtx) { void meterCtx.close().catch(() => undefined); meterCtx = null }
          meterStream?.getTracks().forEach(tr => tr.stop()); meterStream = null
          stream.getTracks().forEach(tr => tr.stop())
          if (!saveOnStopRef.current || !alive) return
          const rawMime = rec.mimeType || mime || 'audio/webm'
          const cleanMime = rawMime.split(';')[0]?.trim() || 'audio/webm'
          const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm'
          const blob = new Blob(chunksRef.current, { type: cleanMime })
          if (blob.size === 0) {
            setSaving(false)
            cbRef.current.onError(t('Microphone access was denied or unavailable.'))
            cbRef.current.onDone()
            return
          }
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
          const file = new File([blob], `voice-note-${stamp}.${ext}`, { type: cleanMime })
          const { onSaveFile: saveFn, editor: ed, onDone: doneFn, onError: errFn } = cbRef.current
          const task = saveFn ? saveFn(file) : ed ? attachFiles(ed, [file]).then(() => undefined) : Promise.resolve()
          void task.catch(() => {
            if (alive) errFn(t('Could not complete the action. Please try again.'))
          }).finally(() => {
            if (alive) { setSaving(false); doneFn() }
          })
        }
        rec.start()
        timer = window.setInterval(() => {
          if (alive && !pausedRef.current) setSeconds(s => s + 1)
        }, 1000)
      } catch (err) {
        if (alive) {
          const name = err instanceof Error ? err.name : ''
          const msg = name === 'NotFoundError'
            ? t('No microphone was found on this device.')
            : t('Microphone access was denied or unavailable.')
          cbRef.current.onError(msg)
          cbRef.current.onDone()
        }
      }
    }
    void start()
    return () => {
      alive = false
      window.clearInterval(timer)
      window.clearInterval(meterTimer)
      if (meterCtx) { void meterCtx.close().catch(() => undefined); meterCtx = null }
      meterStream?.getTracks().forEach(tr => tr.stop()); meterStream = null
      if (recRef.current && recRef.current.state !== 'inactive') {
        try { recRef.current.stop() } catch { /* ignore */ }
      }
      streamRef.current?.getTracks().forEach(tr => tr.stop())
    }
  }, [])

  const togglePause = () => {
    const rec = recRef.current
    if (!rec) return
    if (rec.state === 'recording') {
      try { rec.pause(); setPaused(true) } catch { /* ignore */ }
    } else if (rec.state === 'paused') {
      try { rec.resume(); setPaused(false) } catch { /* ignore */ }
    }
  }

  const stopAndSave = () => {
    if (saving) return
    saveOnStopRef.current = true
    setSaving(true)
    const rec = recRef.current
    if (rec && rec.state !== 'inactive') {
      rec.stop()
    } else {
      setSaving(false)
      cbRef.current.onDone()
    }
  }

  const cancel = () => {
    saveOnStopRef.current = false
    if (recRef.current && recRef.current.state !== 'inactive') {
      try { recRef.current.stop() } catch { /* ignore */ }
    }
    cbRef.current.onDone()
  }

  return (
    <div className="voice-rec-bar" data-paused={paused || undefined} role="region" aria-label={t('Voice recording')} data-testid="voice-recorder">
      <div className="voice-rec-head">
        <span className="voice-rec-badge" aria-hidden="true">
          <Icon name={paused ? 'pause' : 'mic'} size={17} />
        </span>
        <div className="voice-rec-info">
          <span className="voice-rec-label">{paused ? t('Paused') : t('Recording…')}</span>
          <span className="voice-rec-sub">
            <span className="voice-rec-dot" aria-hidden="true" />
            {t('Voice note')}
          </span>
        </div>
        <time className="voice-rec-time" dir="ltr">{fmtSec(seconds)}</time>
      </div>
      <div className="voice-rec-wave" dir="ltr" aria-hidden="true">
        {levels.map((lvl, i) => (
          <span key={i} className="voice-rec-seg" style={{ height: `${Math.round(lvl * 100)}%` }} />
        ))}
      </div>
      <div className="voice-rec-acts">
        <Button size="sm" variant="default" disabled={saving} icon={<Icon name={paused ? 'play' : 'pause'} size={14} />} onClick={togglePause}>{paused ? t('Resume') : t('Pause')}</Button>
        <Button size="sm" variant="default" disabled={saving} icon={<Icon name="x" size={14} />} onClick={cancel}>{t('Cancel')}</Button>
        <Button size="sm" variant="primary" disabled={saving} icon={<Icon name="check" size={14} />} onClick={stopAndSave}>{t('Save')}</Button>
      </div>
    </div>
  )
}
