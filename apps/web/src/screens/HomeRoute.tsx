// Home: the old HomeScreen (copied as it was) fed from the new data layer.
import { useEffect, useMemo, useState } from 'react'
import { isDue } from '@nevis/core'
import { useSettings } from '../deviceSettings'
import { t } from '../i18n'
import { go } from '../router'
import { legacyPages, legacyTasks } from '../shell/adapt'
import type { Workspace } from '../workspace'
import { createQuickVoiceNote, openDailyNote } from '../dailyNote'
import { VoiceRecorder } from '../editor/VoiceRecorder'
import { HomeNote } from './HomeNote'
import { HomeScreen } from './HomeScreen'
import { MobileHomeStudy } from './MobileHomeStudy'

export function HomeRoute({ ws, onOpen, onNewPage, onTemplate, onWorkspaces }: { ws: Workspace; onOpen: (id: string) => void; onNewPage: () => void; onTemplate: (id: string) => void; onWorkspaces?: () => void }) {
  const settings = useSettings()
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 760px)').matches)
  useEffect(() => { const query = matchMedia('(max-width: 760px)'); const change = () => setMobile(query.matches); query.addEventListener('change', change); return () => query.removeEventListener('change', change) }, [])
  const pages = useMemo(() => legacyPages(ws).filter(page => !ws.data.databases.has(page.id)), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const [focusFirstNote] = useState(() => !pages.some(page => !page.deletedAt && page.kind !== 'folder'))
  const tasks = useMemo(() => legacyTasks(ws), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const [due, setDue] = useState<number | null>(null)
  const [voiceOpen, setVoiceOpen] = useState(false)
  useEffect(() => { const f = () => setVoiceOpen(true); window.addEventListener('nevis:quick-voice', f); return () => window.removeEventListener('nevis:quick-voice', f) }, [])
  useEffect(() => { let live = true; void ws.reviewData().then(d => { if (live) setDue(ws.search.cards().filter(c => isDue(d.recs.get(c.id), Date.now())).length) }); return () => { live = false } }, [ws, ws.data, ws.search.ready, ws.search.progress.done])
  const voiceBar = voiceOpen ? (
    <div style={{ padding: '0 20px 12px', maxWidth: 720, margin: '0 auto' }}>
      <VoiceRecorder
        onSaveFile={async file => { const id = await createQuickVoiceNote(ws, file); onOpen(id) }}
        onDone={() => setVoiceOpen(false)}
        onError={msg => ws.notify(msg)}
      />
    </div>
  ) : null
  return (
    <div data-testid="home">
      {voiceBar}
      {mobile ? <MobileHomeStudy pages={pages} onOpen={onOpen} onNew={onNewPage} onAll={() => go({ name: 'all' })} onDailyNote={() => { void openDailyNote(ws).then(onOpen) }} onQuickVoice={() => setVoiceOpen(v => !v)} /> : <HomeScreen
        pages={pages} tasks={tasks} due={due} now={Date.now()} showIcons={settings.showIcons} onCheck={(task, checked) => { const blockId = ws.search.tasks().filter(x => x.page === task.pageId)[task.index]?.task.blockId; void ws.setTaskChecked(task.pageId, blockId ?? '', checked, task.index) }}
        onOpen={onOpen} onNew={onNewPage} onTable={() => go({ name: 'all' })} onCards={() => go({ name: 'cards' })} onTemplates={() => go({ name: 'templates' })} onTemplate={onTemplate}
        onImport={() => { ws.notify(t('Choose Import notes from the workspace list.')); onWorkspaces?.() }} onFiles={() => go({ name: 'files' })} onTasks={() => go({ name: 'tasks' })}
        onDailyNote={() => { void openDailyNote(ws).then(onOpen) }}
        onQuickVoice={() => setVoiceOpen(v => !v)}
        note={<HomeNote ws={ws} onOpen={onOpen} autoFocus={focusFirstNote} />}
      />}
    </div>
  )
}
