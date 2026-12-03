import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { api, refreshSession } from './api'
import { clearRecent } from './recent'
import { clearSession, deviceRemembered, forgetDevice, getExpiry, getToken, onSessionChange, rememberDevice, saveSession } from './session'
import type { Token, User } from './types'

interface AuthState {
  user: User | null
  loading: boolean
  signIn: (username: string, password: string, remember?: boolean) => Promise<void>
  signOut: () => Promise<void>
  /** Swap in a new token for the same user (after a password change or "sign out everywhere") without a loading flash. */
  replaceToken: (t: Token) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const token = useSyncExternalStore(onSessionChange, getToken)
  // A new tab or reopened browser has no access token yet, but may have the refresh cookie: restore before routing
  const [restoring, setRestoring] = useState(() => !getToken() && deviceRemembered())
  useEffect(() => {
    if (restoring) void refreshSession().finally(() => setRestoring(false))
  }, [restoring])

  // Stay signed in: refresh a minute before the access token expires, and when the tab comes back into view
  // (timers don't run while a laptop sleeps, so the token may have expired in the meantime).
  useEffect(() => {
    if (!token) return
    const expiry = getExpiry()
    const timer = expiry ? window.setTimeout(() => void refreshSession(), Math.max(0, expiry - Date.now() - 60_000)) : undefined
    return () => window.clearTimeout(timer)
  }, [token])
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !deviceRemembered()) return
      const expiry = getExpiry()
      if (!expiry || expiry - Date.now() < 2 * 60_000) void refreshSession()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Keyed per signed-in session, not per token: a refreshed token for the same user keeps the profile (no flash)
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<User>('/v1/auth/me'),
    enabled: !!token,
    staleTime: 5 * 60_000,
    retry: false,
  })

  // Wipe the previous user's cached data when they sign out or their session ends. Only then: doing it on first
  // load (no token yet) also cancelled requests that public pages had just started (a guest on /accuracy was stuck
  // on "loading"), and a fresh token for the same user (password change) shouldn't throw away their data.
  const previousToken = useRef(token)
  useEffect(() => {
    if (previousToken.current && !token) qc.removeQueries()
    previousToken.current = token
  }, [token, qc])

  const signIn = useCallback(async (username: string, password: string, remember = true) => {
    const body = new URLSearchParams({ username, password, grant_type: 'password', remember: String(remember) })
    const t = await api.post<Token>('/v1/auth/login', body, { auth: false })
    qc.removeQueries({ queryKey: ['me'] })
    saveSession(t.access_token, t.expires_in)
    rememberDevice()
  }, [qc])

  const signOut = useCallback(async () => {
    try {
      await api.post('/v1/auth/logout', undefined, { auth: false }) // revokes the refresh cookie on the server
    } catch { /* offline: still sign out here */ }
    forgetDevice()
    clearRecent() // shared phones: the next person shouldn't see what you checked
    clearSession()
    qc.clear()
  }, [qc])

  // Same user, new token (password change, "sign out others"): keep their data
  const replaceToken = useCallback((t: Token) => {
    saveSession(t.access_token, t.expires_in)
  }, [])

  const user = token ? (me.data ?? null) : null
  const value = useMemo<AuthState>(() => ({
    user,
    loading: restoring || (!!token && me.isPending),
    signIn,
    signOut,
    replaceToken,
  }), [user, token, restoring, me.isPending, signIn, signOut, replaceToken])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
