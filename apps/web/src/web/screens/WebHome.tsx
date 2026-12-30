import { createQuickVoiceNote, openDailyNote } from '../../dailyNote'
import { useSettings } from '../../deviceSettings'
import { VoiceRecorder } from '../../editor/VoiceRecorder'
import { t } from '../../i18n'
import { go } from '../../router'
import { HomeNote } from '../../screens/HomeNote'
import { HomeScreen } from '../../screens/HomeScreen'
import { useHomeData } from '../../shared/hooks/useHomeData'
import type { Workspace } from '../../workspace'

export function WebHome({
  ws,
  onOpen,
  onNewPage,
  onTemplate,
  onWorkspaces,
}: {
  ws: Workspace
  onOpen: (id: string) => void
  onNewPage: () => void
  onTemplate: (id: string) => void
  onWorkspaces?: () => void
}) {
  const settings = useSettings()
  const { pages, focusFirstNote, tasks, due, voiceOpen, setVoiceOpen } = useHomeData(ws)

  return (
    <div data-testid="home">
      {voiceOpen && (
        <VoiceRecorder
          onSaveFile={async file => { const id = await createQuickVoiceNote(ws, file); onOpen(id) }}
          onDone={() => setVoiceOpen(false)}
          onError={msg => ws.notify(msg)}
        />
      )}
      <HomeScreen
        pages={pages}
        tasks={tasks}
        due={due}
        now={Date.now()}
        showIcons={settings.showIcons}
        onCheck={(task, checked) => {
          const blockId = ws.search.tasks().filter(x => x.page === task.pageId)[task.index]?.task.blockId
          void ws.setTaskChecked(task.pageId, blockId ?? '', checked, task.index)
        }}
        onOpen={onOpen}
        onNew={onNewPage}
        onTable={() => go({ name: 'all' })}
        onCards={() => go({ name: 'cards' })}
        onTemplates={() => go({ name: 'templates' })}
        onTemplate={onTemplate}
        onImport={() => { ws.notify(t('Choose Import notes from the workspace list.')); onWorkspaces?.() }}
        onFiles={() => go({ name: 'files' })}
        onTasks={() => go({ name: 'tasks' })}
        onDailyNote={() => { void openDailyNote(ws).then(onOpen) }}
        onQuickVoice={() => setVoiceOpen(v => !v)}
        note={<HomeNote ws={ws} onOpen={onOpen} autoFocus={focusFirstNote} />}
      />
    </div>
  )
}
