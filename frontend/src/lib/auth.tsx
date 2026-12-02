import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { api } from './api'
import { clearSession, getToken, onSessionChange, saveSession } from './session'
import type { Token, User } from './types'

interface AuthState {
  user: User | null
  loading: boolean
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => void
  /** Swap in a new token for the same user (after a password change or "sign out everywhere") without a loading flash. */
  replaceToken: (t: Token) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const token = useSyncExternalStore(onSessionChange, getToken)

  const me = useQuery({
    queryKey: ['me', token],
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
    if (previousToken.current && !token) {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    }
    previousToken.current = token
  }, [token, qc])

  const signIn = useCallback(async (username: string, password: string) => {
    const body = new URLSearchParams({ username, password, grant_type: 'password' })
    const t = await api.post<Token>('/v1/auth/login', body, { auth: false })
    saveSession(t.access_token, t.expires_in)
  }, [])

  const signOut = useCallback(() => {
    clearSession()
    qc.clear()
  }, [qc])

  const replaceToken = useCallback((t: Token) => {
    if (me.data) qc.setQueryData(['me', t.access_token], me.data)
    saveSession(t.access_token, t.expires_in)
  }, [me.data, qc])

  const user = token ? (me.data ?? null) : null
  const value = useMemo<AuthState>(() => ({
    user,
    loading: !!token && me.isPending,
    signIn,
    signOut,
    replaceToken,
  }), [user, token, me.isPending, signIn, signOut, replaceToken])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
