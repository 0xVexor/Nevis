import { normalizeDecimal } from '../../../packages/core/src/decimal'
import { sortKeyBetween } from '../../../packages/core/src/sortKey'
import { type OpInput, applyAllOps } from './ops'

function cellFieldsForMCP(p: { id: string; type: string }, value: string | boolean | null): Record<string, unknown> {
  const f = `c:${p.id}`
  const empty = value === null || value === ''
  switch (p.type) {
    case 'number': {
      if (empty) return { [f]: null }
      const n = typeof value === 'string' ? normalizeDecimal(value) : null
      if (n === null) throw new Error(`not a valid number: ${String(value)}`)
      return { [f]: n }
    }
    case 'date': {
      if (empty) return { [f]: null }
      const s = String(value).trim()
      if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new Error(`not a valid ISO date (YYYY-MM-DD): ${s}`)
      return { [f]: s.slice(0, 10) }
    }
    case 'checkbox':
      return { [f]: value === true }
    case 'select':
    case 'text':
    case 'url':
      return { [f]: empty ? null : String(value) }
    default:
      throw new Error(`unsupported cell type: ${p.type}`)
  }
}

export function listDatabases(opsJson: string, _wsId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const { fields } = applyAllOps(ops)
  const dbs: { id: string; title: string; parent: string; propertyCount: number; rowCount: number; viewCount: number }[] = []
  const propCounts = new Map<string, number>()
  const rowCounts = new Map<string, number>()
  const viewCounts = new Map<string, number>()
  for (const [, m] of fields) {
    const kind = m.get('$kind')?.val
    if (m.get('trashed')?.val === true) continue
    const dbId = typeof m.get('db')?.val === 'string' ? (m.get('db')!.val as string) : ''
    if (!dbId) continue
    if (kind === 'property') propCounts.set(dbId, (propCounts.get(dbId) ?? 0) + 1)
    else if (kind === 'row') rowCounts.set(dbId, (rowCounts.get(dbId) ?? 0) + 1)
    else if (kind === 'view') viewCounts.set(dbId, (viewCounts.get(dbId) ?? 0) + 1)
  }
  for (const [id, m] of fields) {
    if (m.get('$kind')?.val !== 'database' || m.get('trashed')?.val === true) continue
    dbs.push({
      id,
      title: typeof m.get('title')?.val === 'string' ? (m.get('title')!.val as string) : '',
      parent: typeof m.get('parent')?.val === 'string' ? (m.get('parent')!.val as string) : '',
      propertyCount: propCounts.get(id) ?? 0,
      rowCount: rowCounts.get(id) ?? 0,
      viewCount: viewCounts.get(id) ?? 0,
    })
  }
  return JSON.stringify(dbs)
}

export function readDatabase(opsJson: string, _wsId: string, dbId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const { fields } = applyAllOps(ops)
  const dbMap = fields.get(dbId)
  if (!dbMap || dbMap.get('$kind')?.val !== 'database' || dbMap.get('trashed')?.val === true) {
    return JSON.stringify(null)
  }
  const orderSort = <T extends { sortKey: string; id: string }>(a: T, b: T) =>
    a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

  const properties: {
    id: string
    name: string
    type: string
    isTitle: boolean
    sortKey: string
    config: unknown
    options: { id: string; name: string; color: string; sortKey: string }[]
  }[] = []
  const views: { id: string; name: string; type: string; sortKey: string; config: unknown }[] = []

  for (const [id, m] of fields) {
    if (m.get('trashed')?.val === true || m.get('db')?.val !== dbId) continue
    const kind = m.get('$kind')?.val
    if (kind === 'property') {
      const opts: { id: string; name: string; color: string; sortKey: string }[] = []
      for (const [k, rec] of m) {
        if (!k.startsWith('opt:') || rec.val === null || typeof rec.val !== 'object') continue
        const o = rec.val as { name?: unknown; color?: unknown; sortKey?: unknown }
        opts.push({
          id: k.slice(4),
          name: typeof o.name === 'string' ? o.name : '',
          color: typeof o.color === 'string' ? o.color : 'gray',
          sortKey: typeof o.sortKey === 'string' ? o.sortKey : '',
        })
      }
      opts.sort(orderSort)
      const cfg = m.get('config')?.val ?? {}
      properties.push({
        id,
        name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
        type: typeof m.get('type')?.val === 'string' ? (m.get('type')!.val as string) : 'text',
        isTitle: Boolean(cfg && typeof cfg === 'object' && (cfg as { title?: unknown }).title),
        sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
        config: cfg,
        options: opts,
      })
    } else if (kind === 'view') {
      views.push({
        id,
        name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
        type: typeof m.get('type')?.val === 'string' ? (m.get('type')!.val as string) : 'table',
        sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
        config: m.get('config')?.val ?? {},
      })
    }
  }
  properties.sort(orderSort)
  views.sort(orderSort)

  const rows: { id: string; title: string; sortKey: string; createdAt: number; cells: Record<string, unknown>; namedCells: Record<string, unknown> }[] = []
  for (const [id, m] of fields) {
    if (m.get('trashed')?.val === true || m.get('$kind')?.val !== 'row' || m.get('db')?.val !== dbId) continue
    const cells: Record<string, unknown> = {}
    const namedCells: Record<string, unknown> = {}
    for (const p of properties) {
      if (p.type === 'multiSelect' || p.type === 'relation') {
        const prefix = `c:${p.id}/`
        const ids: string[] = []
        for (const [k, rec] of m) {
          if (k.startsWith(prefix) && rec.val === true) ids.push(k.slice(prefix.length))
        }
        ids.sort()
        cells[p.id] = ids
        if (p.type === 'multiSelect') {
          const optMap = new Map(p.options.map(o => [o.id, o.name]))
          namedCells[p.name] = ids.map(oid => optMap.get(oid) ?? oid)
        } else {
          namedCells[p.name] = ids
        }
      } else if (p.type === 'checkbox') {
        const v = m.get(`c:${p.id}`)?.val === true
        cells[p.id] = v
        namedCells[p.name] = v
      } else {
        const raw = m.get(`c:${p.id}`)?.val ?? null
        cells[p.id] = raw
        if (p.type === 'select' && typeof raw === 'string') {
          const opt = p.options.find(o => o.id === raw)
          namedCells[p.name] = opt ? opt.name : raw
        } else {
          namedCells[p.name] = raw
        }
      }
    }
    const titleProp = properties.find(p => p.isTitle) ?? properties[0]
    const titleVal = titleProp ? cells[titleProp.id] : ''
    rows.push({
      id,
      title: typeof titleVal === 'string' ? titleVal : '',
      sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
      createdAt: Number(m.get('createdAt')?.val ?? 0),
      cells,
      namedCells,
    })
  }
  rows.sort(orderSort)

  return JSON.stringify({
    id: dbId,
    title: typeof dbMap.get('title')?.val === 'string' ? (dbMap.get('title')!.val as string) : '',
    parent: typeof dbMap.get('parent')?.val === 'string' ? (dbMap.get('parent')!.val as string) : '',
    properties,
    views,
    rows,
  })
}

export function nextSortKey(opsJson: string, kind: string, dbId: string, propId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const { fields } = applyAllOps(ops)
  const keys: string[] = []
  if (propId) {
    const pm = fields.get(propId)
    if (pm) {
      for (const [k, rec] of pm) {
        if (k.startsWith('opt:') && rec.val && typeof rec.val === 'object') {
          const sk = (rec.val as { sortKey?: unknown }).sortKey
          if (typeof sk === 'string' && sk) keys.push(sk)
        }
      }
    }
  } else {
    for (const [, m] of fields) {
      if (m.get('$kind')?.val !== kind) continue
      if (dbId && m.get('db')?.val !== dbId) continue
      const sk = m.get('sortKey')?.val
      if (typeof sk === 'string' && sk) keys.push(sk)
    }
  }
  keys.sort()
  const prev = keys.length ? keys[keys.length - 1]! : null
  return sortKeyBetween(prev, null)
}

export function resolvePropertyId(opsJson: string, dbId: string, propRef: string): string {
  const dbRaw = readDatabase(opsJson, '', dbId)
  const db = JSON.parse(dbRaw) as { properties: { id: string; name: string }[] } | null
  if (!db) return ''
  const clean = propRef.trim().toLowerCase()
  const match = db.properties.find(p => p.id === propRef.trim() || p.name.trim().toLowerCase() === clean)
  return match?.id ?? ''
}

export function resolveDatabaseCells(opsJson: string, dbId: string, rowId: string, cellsJson: string): string {
  const dbRaw = readDatabase(opsJson, '', dbId)
  const db = JSON.parse(dbRaw) as {
    properties: { id: string; name: string; type: string; options: { id: string; name: string }[] }[]
    rows: { id: string; cells: Record<string, unknown> }[]
  } | null
  if (!db) throw new Error('database not found')
  const input = JSON.parse(cellsJson) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const existingRow = rowId ? db.rows.find(r => r.id === rowId) : undefined

  const findProp = (k: string) =>
    db.properties.find(p => p.id === k) ??
    db.properties.find(p => p.name.trim().toLowerCase() === k.trim().toLowerCase())

  const resolveOptionId = (prop: { options: { id: string; name: string }[] }, val: string): string => {
    const byId = prop.options.find(o => o.id === val)
    if (byId) return byId.id
    const byName = prop.options.find(o => o.name.trim().toLowerCase() === val.trim().toLowerCase())
    if (byName) return byName.id
    return val
  }

  for (const [rawKey, rawVal] of Object.entries(input)) {
    const prop = findProp(rawKey)
    if (!prop) throw new Error(`unknown property: ${rawKey}`)
    if (prop.type === 'multiSelect' || prop.type === 'relation') {
      const nextIds = new Set<string>()
      const arr = Array.isArray(rawVal) ? rawVal : (typeof rawVal === 'string' && rawVal.trim() ? [rawVal.trim()] : [])
      for (const item of arr) {
        const s = String(item).trim()
        if (!s) continue
        nextIds.add(prop.type === 'multiSelect' ? resolveOptionId(prop, s) : s)
      }
      const prev = Array.isArray(existingRow?.cells[prop.id]) ? (existingRow!.cells[prop.id] as string[]) : []
      for (const oldId of prev) {
        if (!nextIds.has(oldId)) out[`c:${prop.id}/${oldId}`] = false
      }
      for (const newId of nextIds) {
        out[`c:${prop.id}/${newId}`] = true
      }
    } else if (prop.type === 'select') {
      const v = rawVal === null || rawVal === '' ? null : resolveOptionId(prop, String(rawVal))
      Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
    } else if (prop.type === 'checkbox') {
      Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, rawVal === true || rawVal === 'true'))
    } else if (prop.type === 'number') {
      const v = rawVal === null || rawVal === '' ? null : String(rawVal)
      Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
    } else {
      const v = rawVal === null ? null : String(rawVal)
      Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
    }
  }
  return JSON.stringify(out)
}
