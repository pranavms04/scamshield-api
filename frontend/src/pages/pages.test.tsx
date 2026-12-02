import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import fc from 'fast-check'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { useFeedback } from '../components/feedback'
import { VerdictPanel, isUnknown } from '../components/Verdict'
import { VERDICT_LABEL } from '../lib/format'
import { getToken } from '../lib/session'
import type { CheckResponse } from '../lib/types'
import { jsonBody, mockApi, renderApp } from '../test/utils'
import AccuracyPage from './AccuracyPage'
import CheckPage from './CheckPage'
import LoginPage from './LoginPage'
import RegisterPage from './RegisterPage'
import ReportPage from './ReportPage'

const SCAM: CheckResponse = {
  risk_score: 0.92, verdict: 'high_risk', detected_entities: { url: ['bit.ly/x'] },
  signals: { classifier_probability: 0.9, rule_flags: ['Has a short or unusual link'], similar_scams: [],
    reputation: [{ type: 'url', value: 'bit.ly/x', known: true, verified_reports: 3, pending_reports: 0, reputation_score: 0.9, top_scam_type: 'kyc_update' }] },
  explanation: { scam_type: 'kyc_update', red_flags: [], advice: 'Do not click.', source: 'rules' },
  cached: false, latency_ms: 40,
}

/* ------------------------------ Result panel ------------------------------ */

const verdicts = fc.constantFrom('likely_safe', 'suspicious', 'high_risk') as fc.Arbitrary<CheckResponse['verdict']>
const scamTypes = fc.constantFrom('kyc_update', 'fake_job', 'lottery_prize', 'upi_collect', 'loan_app', 'impersonation', 'investment', 'delivery', 'other') as fc.Arbitrary<'other'>
const entityTypes = fc.constantFrom('phone', 'upi', 'url') as fc.Arbitrary<'phone'>
const randomResponse: fc.Arbitrary<CheckResponse> = fc.record({
  risk_score: fc.double({ min: 0, max: 1, noNaN: true }),
  verdict: verdicts,
  detected_entities: fc.dictionary(entityTypes, fc.array(fc.string({ maxLength: 40 }), { maxLength: 3 })),
  signals: fc.record({
    classifier_probability: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
    rule_flags: fc.uniqueArray(fc.string({ minLength: 1, maxLength: 60 }), { maxLength: 9 }),
    reputation: fc.array(fc.record({
      type: entityTypes, value: fc.string({ maxLength: 40 }), known: fc.boolean(),
      verified_reports: fc.nat(50), pending_reports: fc.nat(50),
      reputation_score: fc.double({ min: 0, max: 1, noNaN: true }), top_scam_type: fc.option(scamTypes, { nil: null }),
    }), { maxLength: 3 }),
    similar_scams: fc.array(fc.record({ text: fc.string({ maxLength: 100 }), scam_type: scamTypes, similarity: fc.double({ min: 0, max: 1, noNaN: true }) }), { maxLength: 3 }),
  }),
  explanation: fc.option(fc.record({
    scam_type: scamTypes, red_flags: fc.array(fc.string(), { maxLength: 2 }), advice: fc.string({ maxLength: 200 }),
    source: fc.constantFrom('llm', 'rules') as fc.Arbitrary<'llm'>,
  }), { nil: null }),
  cached: fc.boolean(),
  latency_ms: fc.nat(5000),
})

describe('Result panel', () => {
  it('renders any API response without crashing and always says the verdict in words', () => {
    fc.assert(fc.property(randomResponse, (result) => {
      const { unmount, container } = render(<MemoryRouter><VerdictPanel result={result} /></MemoryRouter>)
      if (isUnknown(result)) {
        // nothing known about it: say "not reported yet", never show a green "safe" meter
        expect(container.textContent).toContain('We have no reports about this yet')
        expect(screen.queryByRole('meter')).toBeNull()
      } else {
        expect(container.textContent).toContain(VERDICT_LABEL[result.verdict])
        expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', String(Math.round(result.risk_score * 100)))
      }
      // every copy button has an accessible name
      for (const b of within(container).queryAllByRole('button')) expect(b).toHaveAccessibleName()
      unmount()
    }), { numRuns: 200 })
  })
})

describe('Checking just a number nobody reported', () => {
  const base: CheckResponse = {
    risk_score: 0, verdict: 'likely_safe', detected_entities: { phone: ['+12025550143'] },
    signals: { classifier_probability: null, rule_flags: [], similar_scams: [],
      reputation: [{ type: 'phone', value: '+12025550143', known: false, verified_reports: 0, pending_reports: 0, reputation_score: 0, top_scam_type: null }] },
    explanation: null, cached: false, latency_ms: 5,
  }

  it('says "not reported yet" instead of "safe"', () => {
    render(<MemoryRouter><VerdictPanel result={base} /></MemoryRouter>)
    expect(screen.getByText('Not reported yet')).toBeInTheDocument()
    expect(screen.getByText(/That doesn’t mean it’s safe/)).toBeInTheDocument()
    expect(screen.queryByText('No warning signs found')).toBeNull()
    expect(screen.queryByRole('meter')).toBeNull()
  })

  it('a message that looks fine still says "no warning signs"', () => {
    render(<MemoryRouter><VerdictPanel result={{ ...base, signals: { ...base.signals, classifier_probability: 0.1 } }} /></MemoryRouter>)
    expect(screen.getByText('No warning signs found')).toBeInTheDocument()
  })

  it('a listed number is a scam alert, not unknown', () => {
    const listed = { ...base, risk_score: 0.95, verdict: 'high_risk' as const, signals: { ...base.signals, reputation: [{ ...base.signals.reputation[0],
      known: true, reputation_score: 0.95, listings: [{ source: 'ScamShield demo data (test only)', kind: 'trusted' as const, threat: 'fake police', reference: null, last_seen: '2026-12-02T00:00:00Z' }] }] } }
    render(<MemoryRouter><VerdictPanel result={listed} /></MemoryRouter>)
    expect(screen.getByText('This is very likely a scam')).toBeInTheDocument()
    expect(screen.getByText(/Listed by ScamShield demo data/)).toBeInTheDocument()
  })
})

/* ------------------------------ Sign up ------------------------------ */

function withRoutes(element: React.ReactElement) {
  return (
    <Routes>
      <Route path="/" element={element} />
      <Route path="/login" element={<p>LOGIN PAGE</p>} />
      <Route path="/app" element={<p>APP HOME</p>} />
      <Route path="/app/reports" element={<p>MY REPORTS</p>} />
    </Routes>
  )
}

async function fillSignup(user: ReturnType<typeof userEvent.setup>, phone = '98765 43210') {
  await user.type(screen.getByLabelText('Full name'), 'Anjali Menon')
  await user.type(screen.getByLabelText('Email'), 'Anjali.M@Example.com')
  await user.type(screen.getByLabelText('Mobile number'), phone)
  await user.selectOptions(screen.getByLabelText('State'), 'Kerala')
  await user.type(screen.getByLabelText('Password'), 'Tide#Lamp82')
  await user.type(screen.getByLabelText('Type password again'), 'Tide#Lamp82')
  await user.click(screen.getByRole('checkbox'))
}

describe('Sign up', () => {
  it('shows a clear message next to every missing field', async () => {
    const user = userEvent.setup()
    renderApp(withRoutes(<RegisterPage />))
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    for (const msg of ['Please enter your name.', 'Please enter your email.', 'Please enter your mobile number.',
      'Please choose your state.', 'Please create a password.', 'Please tick this box to continue.']) {
      expect(screen.getByText(msg)).toBeInTheDocument()
    }
    expect(screen.getByLabelText('Full name')).toHaveFocus()
  })

  it('sends a clean request and goes to sign in', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 201, body: { id: 1 } }))
    renderApp(withRoutes(<RegisterPage />))
    await fillSignup(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument()
    expect(jsonBody(fetch.mock.calls[0][1]!)).toMatchObject({
      full_name: 'Anjali Menon', email: 'Anjali.M@Example.com', phone: '98765 43210', state: 'Kerala', city: null, accept_terms: true,
    })
  })

  it('tells the user when the number already has an account', async () => {
    const user = userEvent.setup()
    mockApi(() => ({ status: 409, body: { detail: 'Phone number already registered' } }))
    renderApp(withRoutes(<RegisterPage />))
    await fillSignup(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('This number already has an account. Try signing in.')).toBeInTheDocument()
  })

  // Fills the whole form 15 times, so it types without per-key delays and gets its own time limit
  // (on slow CI machines it would otherwise time out and keep typing into the next test).
  it('never submits random invalid phone numbers', { timeout: 60_000 }, async () => {
    const user = userEvent.setup({ delay: null })
    await fc.assert(fc.asyncProperty(fc.string({ maxLength: 15 }).filter((s) => !/^\s*(\+?91|0)?[\s-]?[6-9]\d{4}[\s-]?\d{5}\s*$/.test(s) && !/[{[]/.test(s)),
      async (phone) => {
        const fetch = mockApi(() => ({ status: 201 }))
        const { unmount } = renderApp(withRoutes(<RegisterPage />))
        await fillSignup(user, phone || ' ')
        await user.click(screen.getByRole('button', { name: 'Create account' }))
        expect(fetch).not.toHaveBeenCalled()
        unmount()
        fetch.mockRestore()
      }), { numRuns: 15 })
  })
})

/* ------------------------------ Sign in ------------------------------ */

describe('Sign in', () => {
  it.each([
    [401, { detail: 'x' }, 'Wrong details'],
    [429, { detail: 'x' }, 'Too many tries'],
    [403, { detail: 'x' }, 'Account blocked'],
    [502, null, 'We couldn’t sign you in'],
  ])('shows a friendly message for HTTP %i', async (status, body, title) => {
    const user = userEvent.setup()
    mockApi(() => ({ status, body, headers: status === 429 ? { 'Retry-After': '600' } : ({} as Record<string, string>) }))
    renderApp(withRoutes(<LoginPage />))
    await user.type(screen.getByLabelText('Email or mobile number'), 'a@example.com')
    await user.type(screen.getByLabelText('Password'), 'whatever1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText(title)).toBeInTheDocument()
  })

  it('signs in with a mobile number and stores the session', async () => {
    const user = userEvent.setup()
    const fetch = mockApi((url) => url.includes('/login')
      ? { status: 200, body: { access_token: 'tok', token_type: 'bearer', expires_in: 3600 } }
      : { status: 200, body: { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } })
    renderApp(withRoutes(<LoginPage />))
    await user.type(screen.getByLabelText('Email or mobile number'), '98765 43210')
    await user.type(screen.getByLabelText('Password'), 'Tide#Lamp82')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByText('APP HOME')
    expect(getToken()).toBe('tok')
    expect(String(fetch.mock.calls[0][1]!.body)).toContain('username=98765+43210')
  })
})

/* ------------------------------ Check + "was this helpful" ------------------------------ */

describe('Check a message', () => {
  it('checks a message, shows the answer and records "not helpful" feedback', async () => {
    const user = userEvent.setup()
    const fetch = mockApi((url) => url.endsWith('/v1/check') ? { status: 200, body: SCAM } : { status: 201, body: { id: 1 } })
    renderApp(withRoutes(<CheckPage />))
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    expect(screen.getByText('Please paste the message first.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'KYC expiry' }))
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('This is very likely a scam')).toBeInTheDocument()
    expect(screen.getByText('Reported as a scam by 3 people')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'No' }))
    await user.type(screen.getByLabelText('What was wrong?'), 'It was my real bank')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/Thanks for telling us/)).toBeInTheDocument()
    const fb = fetch.mock.calls.find(([u]) => String(u).endsWith('/v1/feedback'))!
    expect(jsonBody(fb[1]!)).toMatchObject({ category: 'result', helpful: false, verdict: 'high_risk', message: 'It was my real bank' })
  })

  it('Ctrl+Enter runs the check', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 200, body: SCAM }))
    renderApp(withRoutes(<CheckPage />))
    await user.type(screen.getByLabelText('Paste the message'), 'Your KYC expired{Control>}{Enter}{/Control}')
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  })

  it('random messages never break the page', async () => {
    const user = userEvent.setup()
    await fc.assert(fc.asyncProperty(fc.string({ minLength: 2, maxLength: 60 }).filter((s) => s.trim().length >= 2 && !/[{[]/.test(s)),
      async (msg) => {
        const fetch = mockApi(() => ({ status: 200, body: SCAM }))
        const { unmount } = renderApp(withRoutes(<CheckPage />))
        await user.type(screen.getByLabelText('Paste the message'), msg)
        await user.click(screen.getByRole('button', { name: 'Check now' }))
        await screen.findByText('This is very likely a scam')
        expect(jsonBody(fetch.mock.calls[0][1]!).message).toBe(msg.trim())
        unmount()
        fetch.mockRestore()
      }), { numRuns: 15 })
  })
})

/* ------------------------------ Report ------------------------------ */

describe('Report a scam', () => {
  it('validates, sends, and handles "already reported"', async () => {
    const user = userEvent.setup()
    let call = 0
    const fetch = mockApi(() => (++call === 1
      ? { status: 409, body: { detail: 'You already have a pending report (#4) for this phone' } }
      : { status: 201, body: { id: 5 } }))
    renderApp(withRoutes(<ReportPage />))
    await user.click(screen.getByRole('button', { name: 'Send report' }))
    expect(screen.getByText('Please type the phone number.')).toBeInTheDocument()
    expect(screen.getByText('Please pick one option.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Phone number'), '12345')
    await user.tab()
    expect(screen.getByText(/Please enter a phone number, like 98765 43210/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Phone number'))
    await user.type(screen.getByLabelText('Phone number'), '98765 43210')
    await user.click(screen.getByLabelText(/Fake KYC or bank update/))
    await user.type(screen.getByLabelText('What happened'), 'They called and asked for my OTP to update KYC.')
    await user.click(screen.getByRole('button', { name: 'Send report' }))
    expect(await screen.findByText('You already reported this')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Send report' }))
    expect(await screen.findByText('MY REPORTS')).toBeInTheDocument()
    expect(jsonBody(fetch.mock.calls[1][1]!)).toMatchObject({ entity_type: 'phone', entity_value: '98765 43210', scam_type: 'kyc_update' })
  })
})

/* ------------------------------ Feedback dialog ------------------------------ */

function OpenFeedback() {
  const { open } = useFeedback()
  return <button onClick={open}>open feedback</button>
}

describe('Feedback', () => {
  it('needs a rating or a message, then sends it and says thank you', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 201, body: { id: 1 } }))
    renderApp(<OpenFeedback />)
    await user.click(screen.getByText('open feedback'))
    const dialog = screen.getByRole('dialog', { name: 'Send feedback' })
    await user.click(within(dialog).getByRole('button', { name: 'Send feedback' }))
    expect(within(dialog).getByText('Choose how it was, or write a few words.')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('radio', { name: 'Good' }))
    await user.type(within(dialog).getByLabelText(/Your email/), 'not-an-email')
    await user.click(within(dialog).getByRole('button', { name: 'Send feedback' }))
    expect(within(dialog).getByText('Please check your email address.')).toBeInTheDocument()

    await user.clear(within(dialog).getByLabelText(/Your email/))
    await user.click(within(dialog).getByRole('button', { name: 'Send feedback' }))
    expect(await within(dialog).findByText('Thank you!')).toBeInTheDocument()
    expect(jsonBody(fetch.mock.calls[0][1]!)).toEqual({ category: 'general', rating: 4, page: '/' })
  })

  it('bug reports need a description', async () => {
    const user = userEvent.setup()
    const fetch = mockApi(() => ({ status: 201 }))
    renderApp(<OpenFeedback />)
    await user.click(screen.getByText('open feedback'))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('radio', { name: 'Something’s broken' }))
    await user.type(within(dialog).getByLabelText('What went wrong?'), 'broken')
    await user.click(within(dialog).getByRole('button', { name: 'Send feedback' }))
    expect(within(dialog).getByText(/at least 10 characters/)).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('explains rate limiting', async () => {
    const user = userEvent.setup()
    mockApi(() => ({ status: 429, body: { detail: 'Rate limit exceeded' } }))
    renderApp(<OpenFeedback />)
    await user.click(screen.getByText('open feedback'))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('radio', { name: 'Okay' }))
    await user.click(within(dialog).getByRole('button', { name: 'Send feedback' }))
    expect(await within(dialog).findByText('Please wait a minute')).toBeInTheDocument()
  })
})

/* ------------------------------ Accuracy page ------------------------------ */

describe('Accuracy page', () => {
  const rate = (hits: number, n: number) => ({ value: hits / n, hits, n, ci95: [0.69, 0.92] as [number, number] })
  const test = {
    test_set: { messages: 96, scams: 41, safe: 55, hard: 25 }, training_messages: 180,
    scams_caught: rate(34, 41), scam_alert_on_scams: rate(7, 41), false_alarms: rate(7, 55), wrongly_red: rate(0, 55),
    by_difficulty: { normal: { scams_caught: rate(31, 34), false_alarms: rate(3, 37) }, hard: { scams_caught: rate(3, 7), false_alarms: rate(4, 18) } },
    scams_caught_by_type: { kyc_update: rate(5, 6), fake_job: rate(2, 5) },
    ranking_auc: { combined: 0.93, classifier_only: 0.95, rules_only: 0.61 },
    limits: ['Offline test: no reputation.'],
  }

  it('shows exact counts, the uncertainty range and what a safe result really means', async () => {
    mockApi(() => ({ status: 200, body: { test, live: { answers: 3, helpful_pct: null, min_answers: 20 } } }))
    renderApp(<AccuracyPage />)
    expect(await screen.findByText(/96 messages it had never seen before/)).toBeInTheDocument()
    expect(screen.getByText('Scams it warned you about').parentElement).toHaveTextContent('34 of 41')
    expect(screen.getByText('Scams it warned you about').parentElement).toHaveTextContent('likely between 69% and 92%')
    expect(screen.getByText(/is not a guarantee/)).toBeInTheDocument()
    expect(screen.getByText(/Not enough answers yet \(3 of 20 needed\)/)).toBeInTheDocument()
    expect(screen.getByText('Fake job or task')).toBeInTheDocument()
  })

  it('shows the live helpful rate once there are enough answers', async () => {
    mockApi(() => ({ status: 200, body: { test, live: { answers: 120, helpful_pct: 86.7, min_answers: 20 } } }))
    renderApp(<AccuracyPage />)
    expect(await screen.findByText('87%')).toBeInTheDocument()
    expect(screen.getByText('of 120 people said their result was helpful.')).toBeInTheDocument()
  })
})

describe('Session privacy', () => {
  it('forgets the previous user’s data on sign-out, but not when a guest first opens a page', async () => {
    const { QueryClient, QueryClientProvider, useQueryClient } = await import('@tanstack/react-query')
    const { AuthProvider } = await import('../lib/auth')
    const { saveSession, clearSession } = await import('../lib/session')
    const { act } = await import('@testing-library/react')
    mockApi(() => ({ status: 200, body: { id: 1, full_name: 'A', email: 'a@example.com', role: 'citizen', is_active: true, created_at: '2026-01-01' } }))
    const qc = new QueryClient()
    qc.setQueryData(['public'], 'kept')
    let client!: ReturnType<typeof useQueryClient>
    function Grab() { client = useQueryClient(); return null }
    render(<QueryClientProvider client={qc}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
    expect(client.getQueryData(['public'])).toBe('kept')         // guest first load: nothing wiped

    act(() => saveSession('tok', 3600))
    act(() => client.setQueryData(['reports', 'mine'], ['private']))
    act(() => clearSession())
    await waitFor(() => expect(client.getQueryData(['reports', 'mine'])).toBeUndefined())  // sign-out: wiped
  })
})
