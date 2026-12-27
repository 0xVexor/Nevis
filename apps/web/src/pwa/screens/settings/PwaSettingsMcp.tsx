import { useEffect, useState } from 'react'
import { createMCPToken, listMCPTokens, revokeMCPToken, type MCPTokenInfo } from '../../../auth'
import { Icon } from '../../../ds'
import { t } from '../../../i18n'
import { SettingsDivider, SettingsGroup } from './PwaSettingsPrimitives'

export function PwaSettingsMcp() {
  const mcpUrl = `${window.location.origin}/mcp`
  const [tokens, setTokens] = useState<MCPTokenInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [showSnippet, setShowSnippet] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    void listMCPTokens()
      .then(list => { if (alive) { setTokens(list); setLoading(false) } })
      .catch(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800)
    } catch { /* clipboard unavailable */ }
  }

  const create = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await createMCPToken(name.trim() || 'MCP Client')
      setCreatedSecret(res.token)
      setTokens(cur => [{ id: res.id, name: res.name, prefix: res.prefix, createdAt: res.createdAt, lastUsed: 0 }, ...cur])
      setName('')
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (id: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await revokeMCPToken(id)
      setTokens(cur => cur.filter(tok => tok.id !== id))
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }

  const snippet = JSON.stringify({
    mcpServers: {
      nevis: {
        httpUrl: mcpUrl,
        headers: {
          Authorization: `Bearer ${createdSecret ?? '<YOUR_MCP_TOKEN>'}`,
        },
      },
    },
  }, null, 2)

  return (
    <div className="ios-set-detail-body" data-testid="settings-connections">
      <SettingsGroup
        title={t('Remote MCP Server')}
        footer={t('Add this URL in ChatGPT or Claude Connectors and sign in with your Nevis username and password.')}
      >
        <div className="ios-set-stack">
          <div className="ios-set-code-row">
            <code className="ios-set-code-val" dir="ltr" data-selectable="true">{mcpUrl}</code>
            <button type="button" className="ios-set-pill-btn is-primary" onClick={() => void copy('url', mcpUrl)}>
              {t(copiedKey === 'url' ? 'Copied' : 'Copy')}
            </button>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t('Personal MCP Tokens')}
        footer={t('Optional bearer tokens for Gemini CLI, Cursor, or custom MCP clients.')}
      >
        <form
          className="ios-set-stack"
          onSubmit={e => { e.preventDefault(); void create() }}
        >
          <div className="ios-set-inline-form">
            <input
              type="text"
              className="ios-set-input"
              dir="auto"
              placeholder={t('e.g. ChatGPT or Gemini CLI')}
              aria-label={t('Create token')}
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <button type="submit" className="ios-set-pill-btn is-primary" disabled={busy}>
              {t('Create')}
            </button>
          </div>

          {error && <p className="ios-set-err" role="alert">{error}</p>}

          {createdSecret && (
            <div className="ios-set-secret-box" role="status">
              <span className="ios-set-secret-head">{t('Copy this token now (shown once)')}</span>
              <code className="ios-set-secret-val" dir="ltr" data-selectable="true">{createdSecret}</code>
              <div>
                <button type="button" className="ios-set-pill-btn is-primary" onClick={() => void copy('secret', createdSecret)}>
                  {t(copiedKey === 'secret' ? 'Copied' : 'Copy token')}
                </button>
              </div>
            </div>
          )}
        </form>

        <SettingsDivider full />

        {loading ? (
          <div className="ios-set-row">
            <span className="ios-set-muted">{t('Loading…')}</span>
          </div>
        ) : tokens.length === 0 ? (
          <div className="ios-set-row">
            <span className="ios-set-muted">{t('No tokens yet.')}</span>
          </div>
        ) : (
          tokens.map((tok, i) => (
            <div key={tok.id}>
              {i > 0 && <SettingsDivider full />}
              <div className="ios-set-row">
                <span className="ios-set-copy">
                  <span className="ios-set-title" dir="auto">{tok.name}</span>
                  <span className="ios-set-subtitle ios-set-mono" dir="ltr">{tok.prefix}</span>
                </span>
                <button
                  type="button"
                  className="ios-set-pill-btn is-danger"
                  disabled={busy}
                  onClick={() => void revoke(tok.id)}
                >
                  {t('Revoke')}
                </button>
              </div>
            </div>
          ))
        )}
      </SettingsGroup>

      <SettingsGroup title={t('Quick Config (Gemini CLI / Cursor)')}>
        <button
          type="button"
          className="ios-set-row ios-set-btn-row"
          aria-expanded={showSnippet}
          onClick={() => setShowSnippet(v => !v)}
        >
          <span className="ios-set-title">{t('MCP JSON snippet')}</span>
          <Icon name={showSnippet ? 'chevron-down' : 'chevron-right'} className={showSnippet ? 'ios-set-chev' : 'ds-flip ios-set-chev'} size={14} />
        </button>
        {showSnippet && (
          <>
            <SettingsDivider />
            <div className="ios-set-stack">
              <pre className="ios-set-pre" dir="ltr" data-selectable="true">{snippet}</pre>
              <div>
                <button type="button" className="ios-set-pill-btn" onClick={() => void copy('snippet', snippet)}>
                  {t(copiedKey === 'snippet' ? 'Copied' : 'Copy config')}
                </button>
              </div>
            </div>
          </>
        )}
      </SettingsGroup>
    </div>
  )
}
