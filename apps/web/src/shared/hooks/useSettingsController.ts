import { useEffect, useState } from 'react'
import { me, type Me } from '../../auth'
import { DEFAULTS, getSettings, updateSettings } from '../../deviceSettings'
import { download } from '../../download'
import { t } from '../../i18n'
import { importMarkdownFiles } from '../../importMarkdown'
import { loadCachedMe } from '../../offlineSession'
import { readSynced } from '../../workspaceSettings'
import type { Workspace } from '../../workspace'

/** Shared settings state and data operations for WebSettings and PwaSettings. */
export function useSettingsController(ws: Workspace) {
  const synced = readSynced(ws)
  const [, setTick] = useState(0)
  useEffect(() => ws.subscribe(() => setTick(n => n + 1)), [ws])

  const [account, setAccount] = useState<Me | null>(() => loadCachedMe())
  useEffect(() => {
    let dead = false
    void me().then(m => { if (!dead && m) setAccount(m) }, () => undefined)
    return () => { dead = true }
  }, [])

  const files = ws.rt.blobStatus()

  const doReset = () => {
    const c = getSettings()
    updateSettings({ ...DEFAULTS, lang: c.lang, dir: c.dir })
  }

  const saveExport = async (kind: 'bundle' | 'markdown') => {
    try {
      const bytes = await (kind === 'bundle' ? ws.exportBundle() : ws.exportMarkdown())
      download(bytes, kind === 'bundle' ? 'nevis.nevis.zip' : 'nevis-markdown.zip')
    } catch {
      ws.notify(t('Could not complete the action. Please try again.'))
    }
  }

  const pickMarkdownImport = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = '.md,.markdown,.txt,.zip'
    input.onchange = () => {
      const picked = [...(input.files ?? [])]
      if (!picked.length) return
      void importMarkdownFiles(ws, picked).then(
        n => ws.notify(n ? t('Imported {n} notes', { n }) : t('No Markdown files found')),
        () => ws.notify(t('Could not complete the action. Please try again.')),
      )
    }
    input.click()
  }

  return { synced, account, files, doReset, saveExport, pickMarkdownImport }
}
