import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import fc from 'fast-check'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppLayout } from '../components/AppLayout'
import { SlowNotice } from '../components/SlowNotice'
import { VerdictPanel } from '../components/Verdict'
import { addRecent, clearRecent, loadRecent, saveReportDraft, summarize } from '../lib/recent'
import { rememberDevice, saveSession } from '../lib/session'
import type { CheckResponse } from '../lib/types'
import { checkedSources, defang, warningText } from '../lib/verdictHelpers'
import { jsonBody, mockApi, renderApp } from '../test/utils'
import CheckPage from './CheckPage'
import ReportPage from './ReportPage'

const SCAM: CheckResponse = {
  risk_score: 0.86, verdict: 'high_risk', detected_entities: { url: ['bit.ly/sbi-kyc'] },
  signals: { classifier_probability: 0.9, rule_flags: ['Tries to rush you ("blocked today", "act now")'], similar_scams: [],
    reputation: [{ type: 'url', value: 'bit.ly/sbi-kyc', known: true, verified_reports: 2, pending_reports: 1, reputation_score: 0.8, top_scam_type: 'kyc_update',
      listings: [{ source: 'OpenPhish', kind: 'feed', threat: 'phishing', reference: null, last_seen: '2026-12-03T00:00:00Z' }] }],
    link_checks: [{ url: 'bit.ly/sbi-kyc', score: 0.25, signs: [{ code: 'shortener', label: 'A short link that hides where it really goes' }],
      expanded_to: null, domain_age_days: null, safe_browsing: false, attribution: null }] },
  explanation: { scam_type: 'kyc_update', red_flags: [], advice: 'Do not click.', source: 'rules' }, cached: false, latency_ms: 40,
}
const UNKNOWN: CheckResponse = {
  risk_score: 0, verdict: 'likely_safe', detected_entities: { phone: ['+919876543210'] }, explanation: null, cached: false, latency_ms: 4,
  signals: { classifier_probability: null, rule_flags: [], similar_scams: [], link_checks: [],
    reputation: [{ type: 'phone', value: '+919876543210', known: false, verified_reports: 0, pending_reports: 0, reputation_score: 0, top_scam_type: null, listings: [] }] },
}
const SAFE_MSG: CheckResponse = { ...UNKNOWN, detected_entities: {}, signals: { ...UNKNOWN.signals, classifier_probability: 0.05, reputation: [] } }

describe('Warn my family: links in the warning are made unclickable', () => {
  it('breaks links but keeps phone numbers', () => {
    expect(defang('Update at http://bit.ly/sbi-kyc now')).toBe('Update at hxxp://bit[.]ly/sbi-kyc now')
    expect(defang('visit sbi-kyc-update.top/login')).toBe('visit sbi-kyc-update[.]top/login')
    expect(defang('call 98765 43210 or +1 202-555-0143')).toBe('call 98765 43210 or +1 202-555-0143')
    expect(defang('visit sbi.co.in.')).toBe('visit sbi[.]co[.]in.')
    expect(defang('Pay Rs.500 by 5.30 pm, e.g. today')).toBe('Pay Rs.500 by 5.30 pm, e.g. today')
  })

  it('no clickable web address survives, whatever the message (random)', () => {
    const word = fc.stringMatching(/^[a-z0-9-]{1,12}$/)
    fc.assert(fc.property(word, fc.constantFrom('com', 'in', 'top', 'xyz', 'ly'), fc.string({ maxLength: 20 }), (name, tld, path) => {
      const out = defang(`see https://${name}.${tld}/${path.replace(/\s/g, '')} today`)
      expect(out).not.toMatch(/https?:\/\//)
      expect(out).not.toContain(`${name}.${tld}/`)
    }), { numRuns: 300 })
  })

  it('the warning says what to do and points to the site', () => {
    const text = warningText(SCAM, { message: 'Your KYC expired, update at bit.ly/sbi-kyc' }, 'https://scamshield.example')
    expect(text).toContain('SCAM ALERT')
    expect(text).toContain('bit[.]ly/sbi-kyc')
    expect(text).not.toContain('bit.ly/sbi-kyc')
    expect(text).toContain('Don’t click links')
    expect(text).toContain('https://scamshield.example')
  })
})

describe('What we checked', () => {
  it('lists every source behind the answer', () => {
    expect(checkedSources(SCAM)).toEqual(['the message wording', 'reports from people (3)', 'scam databases (1 found)',
      'warning signs in the link', 'Google Safe Browsing'])
    expect(checkedSources(UNKNOWN)).toEqual(['reports from people (none yet)', 'scam databases (no match)'])
  })
})

describe('Recent checks on this device', () => {
  it('keeps the latest 10, newest first, without duplicates, and clears', () => {
    for (let i = 0; i < 12; i++) addRecent({ message: `message number ${i}` }, SAFE_MSG)
    addRecent({ message: 'message number 11' }, SCAM)
    const list = loadRecent()
    expect(list).toHaveLength(10)
    expect(list[0].summary).toBe('message number 11')
    expect(list[0].verdict).toBe('high_risk')
    expect(list.filter((r) => r.summary === 'message number 11')).toHaveLength(1)
    clearRecent()
    expect(loadRecent()).toEqual([])
  })

  it('remembers that a number check was "not reported yet", not "safe"', () => {
    addRecent({ phone: '98765 43210' }, UNKNOWN)
    expect(loadRecent()[0]).toMatchObject({ unknown: true, summary: '98765 43210' })
    expect(summarize({ message: 'x'.repeat(200) })).toHaveLength(88)
  })

  it('is cleared when the user signs out', async () => {
    const user = userEvent.setup()
    saveSession('tok', 3600); rememberDevice()
    addRecent({ message: 'private check' }, SCAM)
    mockApi((url) => url.endsWith('/logout') ? { status: 204 }
      : { status: 200, body: { id: 1, full_name: 'Meera P', email: 'm@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } })
    renderApp(<Routes><Route path="/" element={<AppLayout />} /><Route path="/login" element={<p>LOGIN</p>} /></Routes>)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(loadRecent()).toEqual([]))
  })
})

describe('Checking without an account', () => {
  function guestCheck(response: CheckResponse) {
    return mockApi((url) => url.endsWith('/v1/check') ? { status: 200, body: response } : { status: 201, body: { id: 1 } })
  }

  it('a guest can check, gets action buttons, and the check is saved on this device', async () => {
    const user = userEvent.setup()
    const fetch = guestCheck(SCAM)
    renderApp(<CheckPage />)
    await user.type(screen.getByLabelText('Paste the message'), 'Your KYC expired, update at bit.ly/sbi-kyc')
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    const actions = await screen.findByLabelText('What you can do now')
    const call = fetch.mock.calls.find((c) => String(c[0]).endsWith('/v1/check'))!
    expect((call[1]!.headers as Record<string, string>).Authorization).toBeUndefined() // no account needed
    const wa = within(actions).getByRole('link', { name: /Warn my family on WhatsApp/ })
    expect(decodeURIComponent(wa.getAttribute('href')!)).toContain('bit[.]ly/sbi-kyc')
    expect(within(actions).getByRole('link', { name: /Call 1930/ })).toHaveAttribute('href', 'tel:1930')
    expect(within(actions).getByRole('button', { name: 'Report it' })).toBeInTheDocument()
    expect(screen.getByText(/Reporting needs a free account/)).toBeInTheDocument()
    expect(await screen.findByText('Recent checks on this device')).toBeInTheDocument()
    expect(loadRecent()[0].summary).toBe('Your KYC expired, update at bit.ly/sbi-kyc')
  })

  it('tapping a recent check runs it again', async () => {
    const user = userEvent.setup()
    addRecent({ phone: '98765 43210' }, UNKNOWN)
    const fetch = guestCheck(UNKNOWN)
    renderApp(<CheckPage />)
    await user.click(screen.getByRole('button', { name: /98765 43210/ }))
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(jsonBody(fetch.mock.calls[0][1]!)).toEqual({ explain: true, phone: '98765 43210' })
    expect((await screen.findAllByText('Not reported yet')).length).toBeGreaterThan(0) // in the result and the list
    expect(screen.getByRole('button', { name: 'Got a scam from it? Report it' })).toBeInTheDocument()
  })

  it('a guest who hits the limit is told to wait or sign in', async () => {
    const user = userEvent.setup()
    mockApi(() => ({ status: 429, body: { detail: 'Rate limit exceeded' }, headers: { 'Retry-After': '20' } }))
    renderApp(<CheckPage />)
    await user.type(screen.getByLabelText('Paste the message'), 'hello there')
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText(/You’ve checked a lot in the last minute/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login')
  })

  it('a safe-looking message gets no alarm buttons', async () => {
    const user = userEvent.setup()
    guestCheck(SAFE_MSG)
    renderApp(<CheckPage />)
    await user.type(screen.getByLabelText('Paste the message'), 'see you at lunch')
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('No warning signs found')).toBeInTheDocument()
    expect(screen.queryByLabelText('What you can do now')).toBeNull()
  })

  it('a guest’s report survives signing in: the form is filled afterwards', async () => {
    saveSession('tok', 3600)
    saveReportDraft({ entity_type: 'url', entity_value: 'bit.ly/sbi-kyc', message_text: 'Your KYC expired', scam_type: 'kyc_update' })
    mockApi(() => ({ status: 200, body: { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } }))
    renderApp(<ReportPage />)
    expect(await screen.findByDisplayValue('bit.ly/sbi-kyc')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Your KYC expired')).toBeInTheDocument()
  })
})

describe('The answer first, the number second', () => {
  it('no big score at the top; the score is in "See how we checked this"', () => {
    render(<MemoryRouter><VerdictPanel result={SCAM} /></MemoryRouter>)
    expect(screen.queryByText('risk score')).toBeNull()
    expect(screen.getByText('Overall risk score')).toBeInTheDocument()
    expect(screen.getByText('This is very likely a scam')).toBeInTheDocument()
    expect(screen.getByText(/What we checked:/).parentElement).toHaveTextContent('Google Safe Browsing')
  })
})

describe('Waking up message', () => {
  it('appears only after a few seconds of waiting', () => {
    vi.useFakeTimers()
    const { rerender } = render(<SlowNotice pending />)
    expect(screen.queryByText(/Waking up the server/)).toBeNull()
    act(() => { vi.advanceTimersByTime(4100) })
    expect(screen.getByText(/Waking up the server/)).toBeInTheDocument()
    rerender(<SlowNotice pending={false} />)
    expect(screen.queryByText(/Waking up the server/)).toBeNull()
    vi.useRealTimers()
  })
})

describe('Layout for guests', () => {
  it('offers sign in instead of the account, and hides My reports', async () => {
    mockApi(() => ({ status: 200, body: {} }))
    renderApp(<Routes><Route path="/" element={<AppLayout />} /></Routes>)
    expect((await screen.findAllByRole('link', { name: 'Sign in' })).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Create free account' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /My reports/ })).toBeNull()
    expect(screen.getAllByRole('link', { name: /Check/ }).length).toBeGreaterThan(0)
  })
})
