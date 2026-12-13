import { useEffect, useState } from 'react'
import { createMCPToken, listMCPTokens, revokeMCPToken, type MCPTokenInfo } from '../auth'
import { installMCPClient, isDesktop } from '../desktop'
import { Button, Icon, PreferenceGroup, PreferenceRow } from '../ds'
import { t } from '../i18n'

const DEFAULT_PUBLIC_ORIGIN = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.replace(/\/+$/, '') || 'https://nevis.manaz.pro'
const PRODUCTION_MCP_URL = `${DEFAULT_PUBLIC_ORIGIN}/mcp`

export function AIConnectionsSettings() {
  const mcpUrl = isDesktop ? PRODUCTION_MCP_URL : `${window.location.origin}/mcp`
  const [tokens, setTokens] = useState<MCPTokenInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [installedMsg, setInstalledMsg] = useState<string>('')
  const [error, setError] = useState('')

  const oneClickInstall = async (client: 'claude' | 'cursor' | 'gemini', label: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    setInstalledMsg('')
    try {
      const res = await createMCPToken(label)
      setTokens(cur => [{ id: res.id, name: res.name, prefix: res.prefix, createdAt: res.createdAt, lastUsed: 0 }, ...cur])
      const writtenPath = await installMCPClient(client, mcpUrl, res.token)
      setInstalledMsg(`${label}: ${writtenPath}`)
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800)
    } catch { /* ignore */ }
  }

  useEffect(() => {
    let alive = true
    void listMCPTokens()
      .then(list => { if (alive) { setTokens(list); setLoading(false) } })
      .catch(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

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
      setTokens(cur => cur.filter(t => t.id !== id))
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
    <div data-testid="settings-connections">
      <PreferenceGroup
        title={t('Remote MCP Server')}
        hint={t('Connect ChatGPT, Claude, or Gemini directly to your Nevis workspaces.')}
      >
        <PreferenceRow
          wide
          label={t('Server URL (ChatGPT, Claude, Gemini CLI)')}
          hint={t('Add this URL in ChatGPT or Claude Connectors and sign in with your Nevis username and password.')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', width: '100%' }}>
            <code
              dir="ltr"
              style={{
                flex: '1 1 220px',
                minWidth: 0,
                padding: '6px 10px',
                borderRadius: 'var(--ds-r)',
                background: 'var(--ds-sunk)',
                border: '1px solid var(--ds-line)',
                fontSize: 12.5,
                overflowWrap: 'anywhere',
              }}
            >
              {mcpUrl}
            </code>
            <Button size="sm" onClick={() => void copy('url', mcpUrl)}>
              {t(copiedKey === 'url' ? 'Copied' : 'Copy')}
            </Button>
          </div>
        </PreferenceRow>
      </PreferenceGroup>

      {isDesktop && (
        <PreferenceGroup
          title={t('One-Click Desktop Setup')}
          hint={t('Automatically create a token and write Nevis MCP config into your local AI apps.')}
        >
          <PreferenceRow wide label={t('Install into local AI apps')}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void oneClickInstall('claude', 'Claude Desktop')}>
                {t('Connect Claude Desktop')}
              </Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void oneClickInstall('cursor', 'Cursor')}>
                {t('Connect Cursor')}
              </Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void oneClickInstall('gemini', 'Gemini CLI')}>
                {t('Connect Gemini CLI')}
              </Button>
            </div>
          </PreferenceRow>
          {installedMsg && (
            <PreferenceRow wide label={t('Installed config')}>
              <code dir="ltr" style={{ fontSize: 12, color: 'var(--ds-accent)', wordBreak: 'break-all' }}>{installedMsg}</code>
            </PreferenceRow>
          )}
        </PreferenceGroup>
      )}

      <PreferenceGroup
        title={t('Personal MCP Tokens')}
        hint={t('Optional bearer tokens for Gemini CLI, Cursor, or custom MCP clients.')}
      >
        <PreferenceRow wide label={t('Create token')}>
          <form
            style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}
            onSubmit={e => { e.preventDefault(); void create() }}
          >
            <input
              dir="auto"
              placeholder={t('e.g. ChatGPT or Gemini CLI')}
              value={name}
              onChange={e => setName(e.target.value)}
              style={{
                flex: '1 1 180px',
                minWidth: 0,
                height: 32,
                padding: '0 10px',
                borderRadius: 'var(--ds-r)',
                border: '1px solid var(--ds-line)',
                background: 'var(--ds-bg)',
                color: 'var(--ds-text)',
                font: 'inherit',
                fontSize: 13,
              }}
            />
            <Button size="sm" variant="primary" type="submit" disabled={busy}>
              {t('Create token')}
            </Button>
          </form>
        </PreferenceRow>

        {error && (
          <PreferenceRow label={t('Error')}>
            <span style={{ color: 'var(--ds-bad)', fontSize: 13 }}>{error}</span>
          </PreferenceRow>
        )}

        {createdSecret && (
          <PreferenceRow wide label={t('Copy this token now (shown once)')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', width: '100%' }}>
              <code
                dir="ltr"
                style={{
                  flex: '1 1 220px',
                  minWidth: 0,
                  padding: '6px 10px',
                  borderRadius: 'var(--ds-r)',
                  background: 'var(--ds-sunk)',
                  border: '1px solid var(--ds-line)',
                  fontSize: 12,
                  wordBreak: 'break-all',
                }}
              >
                {createdSecret}
              </code>
              <Button size="sm" variant="primary" onClick={() => void copy('secret', createdSecret)}>
                {t(copiedKey === 'secret' ? 'Copied' : 'Copy token')}
              </Button>
            </div>
          </PreferenceRow>
        )}

        {loading ? (
          <PreferenceRow label={t('Active tokens')}>
            <span style={{ fontSize: 13, color: 'var(--ds-text-3)' }}>{t('Loading…')}</span>
          </PreferenceRow>
        ) : tokens.length === 0 ? (
          <PreferenceRow label={t('Active tokens')}>
            <span style={{ fontSize: 13, color: 'var(--ds-text-3)' }}>{t('No tokens yet.')}</span>
          </PreferenceRow>
        ) : (
          tokens.map(tok => (
            <PreferenceRow key={tok.id} label={`${tok.name} (${tok.prefix})`}>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void revoke(tok.id)}>
                <Icon name="trash" size={14} /> {t('Revoke')}
              </Button>
            </PreferenceRow>
          ))
        )}
      </PreferenceGroup>

      <PreferenceGroup title={t('Quick Config (Gemini CLI / Cursor)')}>
        <PreferenceRow wide label={t('MCP JSON snippet')}>
          <div style={{ display: 'grid', gap: 8, width: '100%' }}>
            <pre
              dir="ltr"
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 'var(--ds-r)',
                background: 'var(--ds-sunk)',
                border: '1px solid var(--ds-line)',
                fontSize: 12,
                overflowX: 'auto',
              }}
            >
              {snippet}
            </pre>
            <div>
              <Button size="sm" onClick={() => void copy('snippet', snippet)}>
                {t(copiedKey === 'snippet' ? 'Copied' : 'Copy config')}
              </Button>
            </div>
          </div>
        </PreferenceRow>
      </PreferenceGroup>
    </div>
  )
}
