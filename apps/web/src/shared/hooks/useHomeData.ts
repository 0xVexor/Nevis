import { useEffect, useMemo, useState } from 'react'
import { isDue } from '@nevis/core'
import { projectWorkspacePages, projectWorkspaceTasks } from '../../shell/adapt'
import type { Workspace } from '../../workspace'

/** Shared data hook for both WebHome and PwaHome (zero duplicated data queries). */
export function useHomeData(ws: Workspace) {
  const allProjected = useMemo(() => projectWorkspacePages(ws), [ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const pages = useMemo(() => allProjected.filter(page => !ws.data.databases.has(page.id)), [allProjected, ws.data.databases])
  const [focusFirstNote] = useState(() => !pages.some(page => !page.deletedAt && page.kind !== 'folder'))
  const tasks = useMemo(() => projectWorkspaceTasks(ws), [ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const [due, setDue] = useState<number | null>(null)
  const [totalCards, setTotalCards] = useState(0)
  const [reviewTimes, setReviewTimes] = useState<number[]>([])
  const [voiceOpen, setVoiceOpen] = useState(false)

  useEffect(() => {
    const f = () => setVoiceOpen(true)
    window.addEventListener('nevis:quick-voice', f)
    return () => window.removeEventListener('nevis:quick-voice', f)
  }, [])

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
  }, [ws, ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done])

  return {
    allProjected,
    pages,
    focusFirstNote,
    tasks,
    due,
    totalCards,
    reviewTimes,
    voiceOpen,
    setVoiceOpen,
  }
}
