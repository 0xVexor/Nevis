import { useEffect, useRef } from 'react'
import { createQuickVoiceNote } from '../../dailyNote'
import { useSettings } from '../../deviceSettings'
import { VoiceRecorder } from '../../editor/VoiceRecorder'
import { go } from '../../router'
import { MobileHomeStudy } from '../../screens/MobileHomeStudy'
import { useHomeData } from '../../shared/hooks/useHomeData'
import type { Workspace } from '../../workspace'
import { filterPwaSupportedPages } from '../featurePolicy'

function scrollHomeToTop(host: HTMLElement | null) {
  const scroller = host?.closest<HTMLElement>('.scroller')
    ?? document.querySelector<HTMLElement>('.app[data-mobile-dock] .scroller')
  if (!scroller) return
  const reduceMotion = document.documentElement.dataset.motion === 'reduce'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  scroller.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
}

export function PwaHome({
  ws,
  workspaceName,
  online = true,
  pendingVoice = 0,
  onConsumeVoice,
  onOpen,
  onNewPage,
  onWorkspaces,
}: {
  ws: Workspace
  workspaceName?: string
  online?: boolean
  pendingVoice?: number
  onConsumeVoice?: () => void
  onOpen: (id: string) => void
  onNewPage: () => void
  onWorkspaces?: () => void
}) {
  const settings = useSettings()
  const hostRef = useRef<HTMLDivElement>(null)
  const { allProjected, pages, tasks, due, totalCards, reviewTimes, voiceOpen, setVoiceOpen } = useHomeData(ws)
  const supportedPages = filterPwaSupportedPages(pages, ws)
  const supportedCount = filterPwaSupportedPages(allProjected, ws).filter(p => !p.deletedAt).length

  useEffect(() => {
    if (pendingVoice > 0) {
      setVoiceOpen(true)
      onConsumeVoice?.()
      requestAnimationFrame(() => scrollHomeToTop(hostRef.current))
    }
  }, [pendingVoice, onConsumeVoice, setVoiceOpen])

  useEffect(() => {
    if (!voiceOpen) return
    const frame = requestAnimationFrame(() => scrollHomeToTop(hostRef.current))
    return () => cancelAnimationFrame(frame)
  }, [voiceOpen])

  return (
    <div ref={hostRef} data-testid="home">
      {voiceOpen && (
        <div className="mhs-voice-wrap" data-testid="home-voice-wrap">
          <VoiceRecorder
            onSaveFile={async file => { const id = await createQuickVoiceNote(ws, file); onOpen(id) }}
            onDone={() => setVoiceOpen(false)}
            onError={msg => ws.notify(msg)}
          />
        </div>
      )}
      <MobileHomeStudy
        pages={supportedPages}
        allCount={supportedCount}
        tasks={tasks}
        dueCards={due}
        totalCards={totalCards}
        reviewTimes={reviewTimes}
        workspaceName={workspaceName}
        online={online}
        showIcons={settings.showIcons}
        onOpen={onOpen}
        onNew={onNewPage}
        onAll={() => go({ name: 'all' })}
        onDelete={id => void ws.trash(id)}
        onWorkspaces={onWorkspaces}
      />
    </div>
  )
}
