import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import LoginPage from '../pages/LoginPage'
import { mockApi, renderApp } from '../test/utils'
import { api, refreshSession } from './api'
import { useAuth } from './auth'
import { deviceRemembered, getToken, rememberDevice, saveSession } from './session'

const ME = { id: 1, full_name: 'Meera Pillai', email: 'meera@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' }
const TOKEN = (t: string) => ({ access_token: t, token_type: 'bearer', expires_in: 3600 })

function WhoAmI() {
  const { user, loading, signOut } = useAuth()
  if (loading) return <p>LOADING</p>
  return user ? <><p>HELLO {user.full_name}</p><button onClick={() => void signOut()}>Sign out</button></> : <p>SIGNED OUT</p>
}

describe('staying signed in', () => {
  it('a returning visitor is signed back in silently with the refresh cookie', async () => {
    rememberDevice() // signed in on an earlier visit; the tab's access token is gone
    const fetch = mockApi((url) => url.endsWith('/v1/auth/refresh') ? { status: 200, body: TOKEN('fresh') } : { status: 200, body: ME })
    renderApp(<WhoAmI />)
    expect(screen.getByText('LOADING')).toBeInTheDocument() // no flash of the sign-in page
    expect(await screen.findByText('HELLO Meera Pillai')).toBeInTheDocument()
    expect(getToken()).toBe('fresh')
    expect(fetch.mock.calls.filter((c) => String(c[0]).endsWith('/v1/auth/refresh'))).toHaveLength(1) // once, even in StrictMode
  })

  it('a guest never sends a refresh request', async () => {
    const fetch = mockApi(() => ({ status: 200, body: {} }))
    renderApp(<WhoAmI />)
    expect(await screen.findByText('SIGNED OUT')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('an expired access token is refreshed and the request retried', async () => {
    saveSession('old', 3600)
    const fetch = mockApi((url, init) => {
      if (url.endsWith('/v1/auth/refresh')) return { status: 200, body: TOKEN('new') }
      const auth = (init.headers as Record<string, string>).Authorization
      return auth === 'Bearer new' ? { status: 200, body: { ok: true } } : { status: 401, body: { detail: 'expired' } }
    })
    expect(await api.get('/v1/reports/mine')).toEqual({ ok: true })
    expect(getToken()).toBe('new')
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual(['/v1/reports/mine', '/v1/auth/refresh', '/v1/reports/mine'])
  })

  it('when the refresh cookie is gone too, the user is signed out (no loop)', async () => {
    saveSession('old', 3600)
    rememberDevice()
    const fetch = mockApi(() => ({ status: 401, body: { detail: 'signed out' } }))
    await expect(api.get('/v1/reports/mine')).rejects.toMatchObject({ status: 401 })
    expect(getToken()).toBeNull()
    expect(deviceRemembered()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2) // the request + one refresh attempt
  })

  it('several refreshes at the same moment share one request', async () => {
    const fetch = mockApi(() => ({ status: 200, body: TOKEN('t') }))
    const results = await Promise.all([refreshSession(), refreshSession(), refreshSession()])
    expect(results).toEqual([true, true, true])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('wrong password is not answered with a refresh', async () => {
    const fetch = mockApi(() => ({ status: 401, body: { detail: 'Incorrect email/phone or password' } }))
    await expect(api.post('/v1/auth/login', new URLSearchParams({ username: 'a', password: 'b' }), { auth: false })).rejects.toMatchObject({ status: 401 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('the sign-in form sends the "keep me signed in" choice', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 200, body: TOKEN('t') }))
    renderApp(<LoginPage />)
    expect(screen.getByRole('checkbox', { name: /Keep me signed in on this device/ })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: /Keep me signed in/ }))
    await user.type(screen.getByLabelText('Email or mobile number'), 'meera@example.com')
    await user.type(screen.getByLabelText('Password'), 'Tide#Lamp82')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(String(fetch.mock.calls[0][1]!.body)).toContain('remember=false')
  })

  it('signing out revokes the session on the server and forgets the device', async () => {
    const user = userEvent.setup()
    saveSession('tok', 3600)
    rememberDevice()
    const fetch = mockApi((url) => url.endsWith('/v1/auth/logout') ? { status: 204 } : { status: 200, body: ME })
    renderApp(<WhoAmI />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('SIGNED OUT')).toBeInTheDocument()
    expect(fetch.mock.calls.some((c) => String(c[0]).endsWith('/v1/auth/logout'))).toBe(true)
    expect(getToken()).toBeNull()
    expect(deviceRemembered()).toBe(false)
  })
})
