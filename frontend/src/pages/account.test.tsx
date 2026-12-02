import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { getToken, saveSession } from '../lib/session'
import { jsonBody, mockApi, renderApp } from '../test/utils'
import ForgotPasswordPage from './ForgotPasswordPage'
import HelpPage from './HelpPage'
import LoginPage from './LoginPage'
import PrivacyPage from './PrivacyPage'
import ResetPasswordPage from './ResetPasswordPage'
import SettingsPage from './SettingsPage'

const SITE = { contact_email: 'privacy@scamshield.example', grievance_officer: 'A. Nair', password_reset_by_email: true, reset_link_minutes: 30 }
const ME = { id: 1, full_name: 'Anjali Menon', email: 'anjali@example.com', phone: '+919876543210', state: 'Kerala', city: 'Kochi', role: 'citizen', is_active: true, created_at: '2026-01-01T00:00:00Z' }
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ'

function routes(el: React.ReactElement, path = '/') {
  return (
    <Routes>
      <Route path={path} element={el} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<p>HOME</p>} />
    </Routes>
  )
}

describe('Forgot password', () => {
  it('sends the email and explains what happens next, without revealing if the account exists', async () => {
    const user = userEvent.setup()
    const fetch = mockApi((url) => url.endsWith('/v1/site') ? { status: 200, body: SITE } : { status: 202, body: { detail: 'If an account exists…' } })
    renderApp(<ForgotPasswordPage />)
    await user.click(await screen.findByRole('button', { name: 'Send reset link' }))
    expect(screen.getByText('Please enter your email.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Email'), 'anjali@example.com')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(screen.getByText(/If/).textContent).toMatch(/if anjali@example.com has an account/i)
    expect(screen.getByText(/expires in 30 minutes/)).toBeInTheDocument()
    const call = fetch.mock.calls.find((c) => String(c[0]).endsWith('/forgot-password'))!
    expect(jsonBody(call[1]!)).toEqual({ email: 'anjali@example.com' })
  })

  it('explains the limit when too many emails were requested', async () => {
    const user = userEvent.setup()
    mockApi((url) => url.endsWith('/v1/site') ? { status: 200, body: SITE } : { status: 429, body: { detail: 'We’ve already sent a few reset emails to this address.' } })
    renderApp(<ForgotPasswordPage />)
    await user.type(await screen.findByLabelText('Email'), 'anjali@example.com')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByText('Please wait a little')).toBeInTheDocument()
  })

  it('tells people who to contact when the site can’t send email', async () => {
    mockApi(() => ({ status: 200, body: { ...SITE, password_reset_by_email: false } }))
    renderApp(<ForgotPasswordPage />)
    expect(await screen.findByText('Password reset by email isn’t set up on this site')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: SITE.contact_email })).toHaveAttribute('href', `mailto:${SITE.contact_email}`)
  })

  it('sign-in page links to it', () => {
    renderApp(<LoginPage />)
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password')
  })
})

describe('Reset password', () => {
  it('saves the new password, hides the token from the address bar and confirms on the sign-in page', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 200, body: { detail: 'ok' } }))
    renderApp(routes(<ResetPasswordPage />, '/reset-password'), { route: `/reset-password?token=${TOKEN}` })
    await waitFor(() => expect(window.location.search).not.toContain(TOKEN))
    await user.type(screen.getByLabelText('New password'), 'Tide#Lamp82')
    await user.type(screen.getByLabelText('Type it again'), 'Tide#Lamp82')
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findByText('Your password is changed')).toBeInTheDocument()
    expect(jsonBody(fetch.mock.calls[0][1]!)).toEqual({ token: TOKEN, new_password: 'Tide#Lamp82', confirm_new_password: 'Tide#Lamp82' })
  })

  it('offers a new link when the link is broken or expired', async () => {
    const user = userEvent.setup()
    renderApp(<ResetPasswordPage />, { route: '/reset-password?token=short' })
    expect(screen.getByRole('heading', { name: 'This link doesn’t work' })).toBeInTheDocument()

    mockApi(() => ({ status: 400, body: { detail: 'This reset link is invalid, already used or expired.' } }))
    renderApp(<ResetPasswordPage />, { route: `/reset-password?token=${TOKEN}` })
    await user.type(screen.getAllByLabelText('New password').at(-1)!, 'Tide#Lamp82')
    await user.type(screen.getAllByLabelText('Type it again').at(-1)!, 'Tide#Lamp82')
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findAllByRole('link', { name: 'Send me a new link' })).not.toHaveLength(0)
  })

  it('checks the password rules before sending', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 200, body: {} }))
    renderApp(<ResetPasswordPage />, { route: `/reset-password?token=${TOKEN}` })
    await user.type(screen.getByLabelText('New password'), 'weak')
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(screen.getByText('Your password doesn’t meet all the requirements yet.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('Your account: data and sessions', () => {
  function signedIn(handler: (url: string, init: RequestInit) => { status: number; body?: unknown }) {
    saveSession('old-token', 3600)
    return mockApi((url, init) => url.endsWith('/v1/auth/me') ? { status: 200, body: ME } : handler(url, init))
  }

  it('changing the password keeps this device signed in with the new token', async () => {
    const user = userEvent.setup()
    signedIn(() => ({ status: 200, body: { access_token: 'new-token', token_type: 'bearer', expires_in: 3600 } }))
    renderApp(<SettingsPage />)
    await user.type(await screen.findByLabelText('Current password'), 'Old#Pass77x')
    await user.type(screen.getByLabelText('New password'), 'Tide#Lamp82')
    await user.type(screen.getByLabelText('Confirm new password'), 'Tide#Lamp82')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText(/signed out on other devices/)).toBeInTheDocument()
    expect(getToken()).toBe('new-token')
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeInTheDocument() // no loading flash, page stays
  })

  it('deleting the account needs the password and the word DELETE, then signs out', async () => {
    const user = userEvent.setup()
    const fetch = signedIn((url) => url.endsWith('/delete-account') ? { status: 204 } : { status: 200, body: {} })
    renderApp(routes(<SettingsPage />, '/settings'), { route: '/settings' })
    await user.click(await screen.findByRole('button', { name: 'Delete account' }))
    await user.click(screen.getByRole('button', { name: 'Delete for good' }))
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(screen.getByText('Type DELETE to confirm.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Your password'), 'Old#Pass77x')
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'delete')
    await user.click(screen.getByRole('button', { name: 'Delete for good' }))
    expect(await screen.findByText('HOME')).toBeInTheDocument()
    expect(getToken()).toBeNull()
    const call = fetch.mock.calls.find((c) => String(c[0]).endsWith('/delete-account'))!
    expect(jsonBody(call[1]!)).toEqual({ password: 'Old#Pass77x', confirm: 'delete' })
  })
})

describe('Reading pages', () => {
  it('privacy page names the grievance contact from the server', async () => {
    mockApi(() => ({ status: 200, body: SITE }))
    renderApp(<PrivacyPage />)
    expect(await screen.findByText(/Grievance Officer: A. Nair/)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: SITE.contact_email })[0]).toHaveAttribute('href', `mailto:${SITE.contact_email}`)
    expect(screen.getByText(/don’t save the messages you check/)).toBeInTheDocument()
  })

  it('help page puts the lost-money steps first, with tap-to-call 1930', () => {
    mockApi(() => ({ status: 200, body: SITE }))
    renderApp(<HelpPage />)
    const first = screen.getAllByRole('heading', { level: 2 })[0]
    expect(first).toHaveTextContent('Lost money? Do this now')
    expect(screen.getAllByRole('link', { name: '1930' })[0]).toHaveAttribute('href', 'tel:1930')
  })
})
