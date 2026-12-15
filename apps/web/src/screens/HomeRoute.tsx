// Home: desktop HomeScreen or iOS-parity MobileHomeStudy on phones and tablets.
import { useEffect, useMemo, useState } from 'react'
import { isDue } from '@nevis/core'
import { useSettings } from '../deviceSettings'
import { t } from '../i18n'
import { go } from '../router'
import { projectWorkspacePages, projectWorkspaceTasks } from '../shell/adapt'
import type { Workspace } from '../workspace'
import { createQuickVoiceNote, openDailyNote } from '../dailyNote'
import { VoiceRecorder } from '../editor/VoiceRecorder'
import { useMobileLayout } from '../useMobileLayout'
import { HomeNote } from './HomeNote'
import { HomeScreen } from './HomeScreen'
import { MobileHomeStudy } from './MobileHomeStudy'

export function HomeRoute({
  ws,
  workspaceName,
  online = true,
  onOpen,
  onNewPage,
  onTemplate,
  onWorkspaces,
}: {
  ws: Workspace
  workspaceName?: string
  online?: boolean
  onOpen: (id: string) => void
  onNewPage: () => void
  onTemplate: (id: string) => void
  onWorkspaces?: () => void
}) {
  const settings = useSettings()
  const mobile = useMobileLayout()
  const allProjected = useMemo(() => projectWorkspacePages(ws), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const pages = useMemo(() => allProjected.filter(page => !ws.data.databases.has(page.id)), [allProjected, ws.data.databases])
  const [focusFirstNote] = useState(() => !pages.some(page => !page.deletedAt && page.kind !== 'folder'))
  const tasks = useMemo(() => projectWorkspaceTasks(ws), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const [due, setDue] = useState<number | null>(null)
  const [totalCards, setTotalCards] = useState(0)
  const [reviewTimes, setReviewTimes] = useState<number[]>([])
  const [voiceOpen, setVoiceOpen] = useState(false)
  useEffect(() => { const f = () => setVoiceOpen(true); window.addEventListener('nevis:quick-voice', f); return () => window.removeEventListener('nevis:quick-voice', f) }, [])
  useEffect(() => {
    let live = true
    const cards = ws.search.cards()
    setTotalCards(cards.length)
    void ws.reviewData().then(d => {
      if (!live) return
      setDue(cards.filter(c => isDue(d.recs.get(c.id), Date.now())).length)
      setReviewTimes(d.times)
    })
    return () => { live = false }
  }, [ws, ws.data, ws.search.ready, ws.search.progress.done])
  const voiceBar = voiceOpen ? (
    <VoiceRecorder
      onSaveFile={async file => { const id = await createQuickVoiceNote(ws, file); onOpen(id) }}
      onDone={() => setVoiceOpen(false)}
      onError={msg => ws.notify(msg)}
    />
  ) : null
  return (
    <div data-testid="home">
      {mobile ? (
        <>
          {voiceBar && <div className="mhs-voice-wrap">{voiceBar}</div>}
          <MobileHomeStudy
            pages={pages}
            allCount={allProjected.filter(p => !p.deletedAt).length}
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
        </>
      ) : (
        <>
          {voiceBar}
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
        </>
      )}
    </div>
  )
}
