import { useEffect } from 'react'
import { isDue } from '@nevis/core'
import { useSettings } from './deviceSettings'
import { localYmd } from './dailyNote'
import { t } from './i18n'
import type { Workspace } from './workspace'

const SEEN_KEY = 'nevis:reminded'

function wasNotifiedToday(day: string, kind: string): boolean {
  try {
    const raw = localStorage.getItem(SEEN_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    return map[kind] === day
  } catch { return false }
}

function markNotifiedToday(day: string, kind: string): void {
  try {
    const raw = localStorage.getItem(SEEN_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    map[kind] = day
    localStorage.setItem(SEEN_KEY, JSON.stringify(map))
  } catch { /* private mode */ }
}

function showBrowserNotification(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try { new Notification(title, { body }) } catch { /* ignore */ }
}

/** Checks for due tasks and due flashcards when reminders are enabled, notifying at most once per day per category. */
export function useReminders(ws: Workspace | null) {
  const { cardReminders } = useSettings()
  useEffect(() => {
    if (!ws || !cardReminders) return
    let dead = false
    const check = async () => {
      if (dead || !ws.search.ready) return
      const today = localYmd()
      const tasks = ws.search.tasks().filter(x => !x.task.checked && x.task.due && x.task.due.slice(0, 10) <= today)
      if (tasks.length > 0 && !wasNotifiedToday(today, 'tasks')) {
        markNotifiedToday(today, 'tasks')
        const msg = tasks.length === 1 ? t('1 task is due today: {text}', { text: tasks[0]!.task.text }) : t('{n} tasks are due today', { n: tasks.length })
        ws.notify(msg)
        showBrowserNotification('Nevis', msg)
      }
      try {
        const review = await ws.reviewData()
        if (dead) return
        const dueCards = ws.search.cards().filter(c => isDue(review.recs.get(c.id), Date.now())).length
        if (dueCards > 0 && !wasNotifiedToday(today, 'cards')) {
          markNotifiedToday(today, 'cards')
          const msg = t('{n} flashcards ready to review', { n: dueCards })
          ws.notify(msg)
          showBrowserNotification('Nevis', msg)
        }
      } catch { /* ignore */ }
    }
    const startTimer = window.setTimeout(() => void check(), 3500)
    const interval = window.setInterval(() => void check(), 5 * 60_000)
    return () => { dead = true; window.clearTimeout(startTimer); window.clearInterval(interval) }
  }, [ws, cardReminders])
}
