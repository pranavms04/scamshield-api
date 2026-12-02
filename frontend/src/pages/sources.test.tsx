import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { normalizeAnyPhone } from '../lib/validation'
import { saveSession } from '../lib/session'
import { jsonBody, mockApi, renderApp } from '../test/utils'
import LookupPage from './LookupPage'
import ReportPage from './ReportPage'

describe('international phone numbers (same rules as the API)', () => {
  it.each([
    ['+1 912-642-9003', '+19126429003'], ['001-844-699-2400', '+18446992400'], ['+92 300 1234567', '+923001234567'],
    ['+91 98765 43210', '+919876543210'], ['98765 43210', '+919876543210'], ['0484 2345678', '+914842345678'],
    ['(763) 274-3899', '+917632743899'], ['+1 23', null], ['+0 12345678', null], ['Rs 50000', null],
  ])('%s → %s', (raw, out) => expect(normalizeAnyPhone(raw)).toBe(out))

  it('never throws and only returns E.164 numbers', () => {
    fc.assert(fc.property(fc.string({ maxLength: 40 }), (raw) => {
      const out = normalizeAnyPhone(raw)
      expect(out === null || /^\+[1-9]\d{7,14}$/.test(out)).toBe(true)
    }), { numRuns: 1500 })
  })
})

describe('outside scam databases', () => {
  it('lookup shows who listed it, when, and links to the source', async () => {
    saveSession('t', 3600)
    mockApi((url) => url.includes('/auth/me')
      ? { status: 200, body: { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } }
      : { status: 200, body: {
          type: 'url', value: 'evil-bank-kyc.xyz/login', known: true, verified_reports: 0, pending_reports: 0,
          reputation_score: 0.9, top_scam_type: null,
          listings: [{ source: 'URLhaus', kind: 'feed', threat: 'phishing', reference: 'https://urlhaus.abuse.ch/url/3302/', last_seen: '2026-12-02T06:00:00Z' }],
        } })
    renderApp(<LookupPage />, { route: '/app/lookup?type=url&value=evil-bank-kyc.xyz%2Flogin' })
    expect(await screen.findByRole('heading', { name: 'Scam alert: listed in a scam database' })).toBeInTheDocument()
    expect(screen.getByText('Listed by URLhaus')).toBeInTheDocument()
    expect(screen.getByText(/Public scam-link database, updated automatically · last seen/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Source' })).toHaveAttribute('href', 'https://urlhaus.abuse.ch/url/3302/')
    expect(screen.getByText(/Don’t pay, reply or share any code/)).toBeInTheDocument()
  })

  it('report form accepts an international number', async () => {
    const user = userEvent.setup()
    saveSession('t', 3600)
    const fetch = mockApi((url) => url.includes('/auth/me')
      ? { status: 200, body: { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } }
      : { status: 201, body: { id: 9 } })
    renderApp(<ReportPage />)
    await user.type(await screen.findByLabelText('Phone number'), '+1 912 642 9003')
    await user.click(screen.getByRole('radio', { name: /Fake prize or lottery/ }))
    await user.type(screen.getByLabelText(/What happened/), 'They called saying I won a refund and asked for my card number')
    await user.click(screen.getByRole('button', { name: /Send report/ }))
    const call = fetch.mock.calls.find((c) => String(c[0]).endsWith('/v1/reports'))
    expect(call).toBeTruthy()
    expect(jsonBody(call![1]!)).toMatchObject({ entity_type: 'phone', entity_value: '+1 912 642 9003' })
  })
})

describe('warning signs in links', () => {
  const ME = { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' }
  const lookup = (score: number, signs: { code: string; label: string }[], extra = {}) => ({
    type: 'url', value: 'icici-netbanking-secure.xyz/verify', known: false, verified_reports: 0, pending_reports: 0,
    reputation_score: 0, top_scam_type: null, listings: [],
    link_check: { url: 'icici-netbanking-secure.xyz/verify', score, signs, expanded_to: null, domain_age_days: 3, safe_browsing: null, attribution: null, ...extra },
  })

  it('lookup warns about a fake bank link nobody has reported yet', async () => {
    saveSession('t', 3600)
    mockApi((url) => url.includes('/auth/me') ? { status: 200, body: ME } : { status: 200, body: lookup(0.86, [
      { code: 'brand_impersonation', label: 'Uses the name ICICI but isn’t the official website' },
      { code: 'new_domain', label: 'This website was created 3 days ago' },
    ]) })
    renderApp(<LookupPage />, { route: '/app/lookup?type=url&value=icici-netbanking-secure.xyz%2Fverify' })
    expect(await screen.findByRole('heading', { name: 'Scam alert: this link looks fake' })).toBeInTheDocument()
    expect(screen.getByText('Warning signs in this link')).toBeInTheDocument()
    expect(screen.getByText('This website was created 3 days ago')).toBeInTheDocument()
  })

  it('weaker signs say "be careful", not "scam alert"', async () => {
    saveSession('t', 3600)
    mockApi((url) => url.includes('/auth/me') ? { status: 200, body: ME } : { status: 200, body: lookup(0.44, [
      { code: 'brand_in_name', label: 'Has Amazon inside its name but isn’t the official website' },
      { code: 'risky_tld', label: 'Ends in “.xyz”, which scam sites use a lot' },
    ]) })
    renderApp(<LookupPage />, { route: '/app/lookup?type=url&value=amazonsupport-in.xyz' })
    expect(await screen.findByRole('heading', { name: 'Be careful: this link shows warning signs' })).toBeInTheDocument()
    expect(screen.getByText(/Don’t log in, pay or share details on this site/)).toBeInTheDocument()
  })

  it('credits Google only when Safe Browsing was the source, and shows where a short link leads', async () => {
    const { render } = await import('@testing-library/react')
    const { MemoryRouter } = await import('react-router-dom')
    const { VerdictPanel } = await import('../components/Verdict')
    const result = {
      risk_score: 0.9, verdict: 'high_risk' as const, detected_entities: { url: ['bit.ly/abc'] }, explanation: null, cached: false, latency_ms: 9,
      signals: { classifier_probability: null, rule_flags: [], similar_scams: [], reputation: [],
        link_checks: [{ url: 'bit.ly/abc', score: 0.9, expanded_to: 'bad.example/login', domain_age_days: null, safe_browsing: true,
          attribution: 'Advisory provided by Google', signs: [{ code: 'shortener', label: 'A short link that hides where it really goes' },
            { code: 'safe_browsing', label: 'Google Safe Browsing lists this site as dangerous' }] }] },
    }
    render(<MemoryRouter><VerdictPanel result={result} /></MemoryRouter>)
    expect(screen.getByText('Google Safe Browsing lists this site as dangerous')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Advisory provided by Google' })).toHaveAttribute('href', 'https://developers.google.com/safe-browsing/v4/advisory')
    expect(screen.getByText('bad.example/login')).toBeInTheDocument()
  })
})
