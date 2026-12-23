import { useState } from 'react'
import { Tag } from '../../ds'
import { t } from '../../i18n'
import type { Workspace } from '../../workspace'

/**
 * Presentation-neutral card tag editor used in both WebFlashcards and PwaFlashcards.
 * Displays the card's own removable tags, inherited deck/parent tags, and an inline add-tag field.
 */
export function FlashcardTags({ ws, cardId, pageId }: { ws: Workspace; cardId: string; pageId: string }) {
  const [draft, setDraft] = useState('')
  const nameOf = (id: string) => ws.data.tags.find(x => x.id === id)?.name ?? ''
  const own = (ws.data.cardTags.get(cardId) ?? []).map(nameOf).filter(Boolean)
  const inherited: string[] = []
  const byId = new Map(ws.data.pages.map(p => [p.id, p]))
  for (let id = pageId, seen = new Set<string>(); id && !seen.has(id); seen.add(id), id = byId.get(id)?.parent ?? '') {
    for (const tg of ws.data.pageTags.get(id) ?? []) {
      const n = nameOf(tg)
      if (n && !own.includes(n) && !inherited.includes(n)) inherited.push(n)
    }
  }
  const add = () => {
    const name = draft.trim().replace(/^#/, '')
    setDraft('')
    if (name) void ws.tagCardByName(cardId, name, true).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
  }

  return (
    <div className="fc-card-tags" data-testid="fc-card-tags" onKeyDown={e => e.stopPropagation()}>
      {own.map(n => <Tag key={'own:' + n} label={n} onRemove={() => void ws.tagCardByName(cardId, n, false)} removeLabel={t('Remove tag')} />)}
      {inherited.map(n => <span key={'deck:' + n} className="fc-card-tag-inherited" dir="auto" title={t('Tag of the deck')}>#{n}</span>)}
      <input
        className="fc-card-tag-input"
        dir="auto"
        list="fc-tag-names"
        value={draft}
        placeholder={t('Add a tag')}
        aria-label={t('Add a tag to this card')}
        data-testid="fc-card-tag-input"
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); add() }
          else if (e.key === 'Escape') setDraft('')
        }}
        onBlur={add}
      />
      <datalist id="fc-tag-names">{ws.data.tags.map(x => <option key={x.id} value={x.name} />)}</datalist>
    </div>
  )
}
