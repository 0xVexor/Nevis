import { createQuickVoiceNote } from '../../dailyNote'
import { useSettings } from '../../deviceSettings'
import { VoiceRecorder } from '../../editor/VoiceRecorder'
import { go } from '../../router'
import { MobileHomeStudy } from '../../screens/MobileHomeStudy'
import { useHomeData } from '../../shared/hooks/useHomeData'
import type { Workspace } from '../../workspace'
import { filterPwaSupportedPages } from '../featurePolicy'

export function PwaHome({
  ws,
  workspaceName,
  online = true,
  onOpen,
  onNewPage,
  onWorkspaces,
}: {
  ws: Workspace
  workspaceName?: string
  online?: boolean
  onOpen: (id: string) => void
  onNewPage: () => void
  onWorkspaces?: () => void
}) {
  const settings = useSettings()
  const { allProjected, pages, tasks, due, totalCards, reviewTimes, voiceOpen, setVoiceOpen } = useHomeData(ws)
  const supportedPages = filterPwaSupportedPages(pages, ws)
  const supportedCount = filterPwaSupportedPages(allProjected, ws).filter(p => !p.deletedAt).length

  return (
    <div data-testid="home">
      {voiceOpen && (
        <div className="mhs-voice-wrap">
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
