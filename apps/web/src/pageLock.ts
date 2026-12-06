import { useSyncExternalStore } from 'react'
import { setSetting } from '@nevis/core'
import type { Workspace } from './workspace'

const unlocked = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function hasLockPin(ws: Workspace): boolean {
  const v = ws.data.settings.lockPin
  return typeof v === 'string' && v.includes(':')
}

export function isPageMarkedLocked(ws: Workspace, pageId: string): boolean {
  return ws.data.settings[`lock:${pageId}`] === true
}

export function isPageUnlockedInSession(pageId: string): boolean {
  return unlocked.has(pageId)
}

export function isPageCurrentlyLocked(ws: Workspace, pageId: string): boolean {
  return isPageMarkedLocked(ws, pageId) && !unlocked.has(pageId)
}

export function usePageLockState(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => unlocked.size,
  )
}

export async function setLockPin(ws: Workspace, pin: string): Promise<void> {
  const salt = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
  const digest = await sha256Hex(`${salt}:${pin}`)
  await ws.mutate([ws.ws], c => setSetting(c, 'lockPin', `${salt}:${digest}`))
}

export async function verifyLockPin(ws: Workspace, pin: string): Promise<boolean> {
  const raw = ws.data.settings.lockPin
  if (typeof raw !== 'string' || !raw.includes(':')) return false
  const [salt, expected] = raw.split(':', 2)
  const actual = await sha256Hex(`${salt}:${pin}`)
  return actual === expected
}

export async function setPageLocked(ws: Workspace, pageId: string, locked: boolean): Promise<void> {
  await ws.mutate([ws.ws], c => setSetting(c, `lock:${pageId}`, locked))
  if (locked) unlocked.delete(pageId)
  else unlocked.add(pageId)
  emit()
}

export function unlockPageInSession(pageId: string): void {
  unlocked.add(pageId)
  emit()
}

export function lockAllInSession(): void {
  unlocked.clear()
  emit()
}

const BIO_KEY = 'nevis:biometric-cred'

function b64uEncode(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64uDecode(str: string): Uint8Array<ArrayBuffer> {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)
  const bin = atob(pad)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (typeof PublicKeyCredential === 'undefined' || !navigator.credentials) return false
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch { return false }
}

export function hasBiometricEnrolled(): boolean {
  try { return !!localStorage.getItem(BIO_KEY) } catch { return false }
}

export async function enrollBiometric(): Promise<boolean> {
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32))
    const userId = crypto.getRandomValues(new Uint8Array(16))
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Nevis' },
        user: { id: userId, name: 'nevis-lock', displayName: 'Nevis Page Lock' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
        },
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null
    if (!cred) return false
    localStorage.setItem(BIO_KEY, b64uEncode(cred.rawId))
    return true
  } catch {
    return false
  }
}

export async function verifyBiometric(): Promise<boolean> {
  try {
    const raw = localStorage.getItem(BIO_KEY)
    if (!raw) return false
    const challenge = crypto.getRandomValues(new Uint8Array(32))
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ type: 'public-key', id: b64uDecode(raw) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })
    return !!assertion
  } catch {
    return false
  }
}
