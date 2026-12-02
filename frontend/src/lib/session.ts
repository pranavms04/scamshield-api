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

/** When the current access token expires (ms since epoch), or null if there is none. */
export function getExpiry(): number | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  try { return (JSON.parse(raw) as Stored).expiresAt } catch { return null }
}

/*
 * "This browser may be signed in": a hint only (no secret), kept in localStorage so a new tab or a reopened browser
 * knows to try the HttpOnly refresh cookie. Guests never set it, so they don't send pointless refresh requests.
 */
const HINT = 'scamshield.remembered'
export const rememberDevice = () => localStorage.setItem(HINT, '1')
export const forgetDevice = () => localStorage.removeItem(HINT)
export const deviceRemembered = () => localStorage.getItem(HINT) === '1'
