/**
 * Access token storage. Kept in sessionStorage (cleared when the tab closes) rather than
 * localStorage, and dropped as soon as it expires. Listeners let React react to sign-out.
 */
const KEY = 'scamshield.session'

interface Stored { token: string; expiresAt: number }

const listeners = new Set<() => void>()

export function getToken(): string | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as Stored
    if (Date.now() >= s.expiresAt) {
      sessionStorage.removeItem(KEY)
      return null
    }
    return s.token
  } catch {
    sessionStorage.removeItem(KEY)
    return null
  }
}

export function saveSession(token: string, expiresInSeconds: number) {
  const stored: Stored = { token, expiresAt: Date.now() + expiresInSeconds * 1000 - 30_000 }
  sessionStorage.setItem(KEY, JSON.stringify(stored))
  listeners.forEach((l) => l())
}

export function clearSession() {
  if (!sessionStorage.getItem(KEY)) return
  sessionStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}

export function onSessionChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
