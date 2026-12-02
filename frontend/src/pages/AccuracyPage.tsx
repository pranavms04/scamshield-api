import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, FlaskConical, MessageSquareHeart, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { HelplineNote, Logo } from '../components/brand'
import { useFeedback } from '../components/feedback'
import { Alert, ButtonLink, Card, Skeleton } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { SCAM_TYPE_LABEL } from '../lib/format'
import type { AccuracyResponse, Rate, ScamType } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

const pct = (v: number) => `${Math.round(v * 100)}%`

/** "34 of 41" + "83%" + "likely between 69% and 92%": exact counts first, so a small test isn't oversold. */
function Stat({ icon, tone, label, rate, children }: { icon: ReactNode; tone: 'safe' | 'warn' | 'brand'; label: string; rate: Rate; children?: ReactNode }) {
  const color = { safe: 'text-safe bg-safe-soft', warn: 'text-warn bg-warn-soft', brand: 'text-brand bg-brand-soft' }[tone]
  return (
    <Card className="flex flex-col p-5">
      <span className={`flex size-10 items-center justify-center rounded-lg ${color}`} aria-hidden>{icon}</span>
      <p className="mt-4 text-[15px] text-ink-2">{label}</p>
      <p className="mt-1 text-[32px] leading-none font-semibold text-ink tabular-nums">
        {rate.hits} <span className="text-lg font-normal text-ink-3">of {rate.n}</span>
      </p>
      <p className="mt-2 text-sm text-ink-2">
        <span className="font-medium text-ink">{rate.value === null ? '–' : pct(rate.value)}</span>
        {rate.n > 0 && <> · likely between {pct(rate.ci95[0])} and {pct(rate.ci95[1])}</>}
      </p>
      {children && <p className="mt-3 border-t border-line pt-3 text-sm text-ink-2">{children}</p>}
    </Card>
  )
}

function Bar({ label, rate }: { label: string; rate: Rate }) {
  const v = rate.value ?? 0
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[180px_minmax(0,1fr)_64px]">
      <span className="text-[15px] text-ink">{label}</span>
      <span className="order-3 col-span-2 h-2 overflow-hidden rounded-full bg-sunken sm:order-none sm:col-span-1" aria-hidden>
        <span className={`block h-full rounded-full ${v >= 0.8 ? 'bg-safe' : v >= 0.6 ? 'bg-warn' : 'bg-danger'}`} style={{ width: `${v * 100}%` }} />
      </span>
      <span className="text-right text-sm text-ink-2 tabular-nums">{rate.hits} of {rate.n}</span>
    </li>
  )
}

export default function AccuracyPage() {
  usePageTitle('How accurate is it?')
  const { user } = useAuth()
  const feedback = useFeedback()
  const q = useQuery({ queryKey: ['accuracy'], queryFn: () => api.get<AccuracyResponse>('/v1/model/accuracy'), staleTime: 5 * 60_000 })
  const t = q.data?.test
  const live = q.data?.live

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1080px] items-center justify-between px-4 sm:px-8">
        <Link to="/" aria-label="ScamShield home"><Logo /></Link>
        <ButtonLink to={user ? '/app' : '/'} variant="secondary" size="sm">
          <ArrowLeft className="size-4" aria-hidden /> {user ? 'Back to app' : 'Home'}
        </ButtonLink>
      </header>

      <main className="mx-auto max-w-[1080px] px-5 pt-6 pb-16 sm:px-8">
        <p className="text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase">Honest numbers</p>
        <h1 className="mt-1.5 text-[28px] leading-tight font-semibold text-ink sm:text-[36px]">How accurate is ScamShield?</h1>

        {q.isPending && (
          <div className="mt-8 grid gap-4 sm:grid-cols-3" aria-label="Loading">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-48 rounded-xl" />)}
          </div>
        )}
        {q.isError && <Alert tone="danger" title="We couldn’t load the numbers" className="mt-8">{q.error.message}</Alert>}
        {q.data && !t && <Alert tone="info" title="Not measured yet" className="mt-8">Test results will appear here after the first evaluation run.</Alert>}

        {t && (
          <>
            <p className="mt-3 max-w-2xl text-[17px] text-ink-2">
              We tested it on <strong className="font-semibold text-ink">{t.test_set.messages} messages it had never seen before</strong>:{' '}
              {t.test_set.scams} scams and {t.test_set.safe} normal messages, including {t.test_set.hard} deliberately tricky ones.
              Here is what happened.
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              <Stat icon={<ShieldAlert className="size-5" />} tone="safe" label="Scams it warned you about" rate={t.scams_caught}>
                {t.scam_alert_on_scams.hits} of these got a red “Scam alert”; the rest got “Be careful”.
              </Stat>
              <Stat icon={<TriangleAlert className="size-5" />} tone="warn" label="Normal messages it wrongly warned about" rate={t.false_alarms}>
                Usually real bank or government alerts that use words like KYC, PAN or refund.
              </Stat>
              <Stat icon={<ShieldCheck className="size-5" />} tone="brand" label="Normal messages wrongly marked “Scam alert”" rate={t.wrongly_red}>
                A red alert is the answer we are most careful about.
              </Stat>
            </div>

            <section className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <Card className="p-5 sm:p-6">
                <h2 className="text-lg font-semibold text-ink">What this means for you</h2>
                <ul className="mt-3 flex flex-col gap-3 text-[15px] text-ink-2">
                  <li><strong className="font-medium text-ink">Take every warning seriously.</strong> Most warnings in our test were real scams.</li>
                  <li>
                    <strong className="font-medium text-ink">“No warning signs found” is not a guarantee.</strong>{' '}
                    About {t.scams_caught.n - t.scams_caught.hits} in {t.scams_caught.n} scams got no warning, mostly clever ones that
                    don’t use the usual tricks (we caught {t.by_difficulty.hard.scams_caught.hits} of {t.by_difficulty.hard.scams_caught.n} of those).
                  </li>
                  <li><strong className="font-medium text-ink">Some rules never change:</strong> never share your OTP, PIN or password, and never pay to “receive” money, whatever any app says.</li>
                  <li>If a number, UPI ID or link was confirmed as a scam by our team, you always get a red alert, even if the message looks normal.</li>
                </ul>
              </Card>

              <Card className="p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                  <MessageSquareHeart className="size-5 text-brand" aria-hidden /> What people say
                </h2>
                {live && live.helpful_pct !== null ? (
                  <>
                    <p className="mt-3 text-[32px] leading-none font-semibold text-ink tabular-nums">{Math.round(live.helpful_pct)}%</p>
                    <p className="mt-2 text-sm text-ink-2">of {live.answers} people said their result was helpful.</p>
                  </>
                ) : (
                  <p className="mt-3 text-sm text-ink-2">
                    Not enough answers yet ({live?.answers ?? 0} of {live?.min_answers ?? 20} needed). We don’t show a percentage until it means something.
                  </p>
                )}
                <p className="mt-3 text-sm text-ink-2">Every result has a “Was this helpful?” question. Your answers show us where we get it wrong.</p>
                <button onClick={feedback.open} className="mt-3 inline-flex min-h-10 cursor-pointer items-center text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover">
                  Tell us about a wrong result
                </button>
              </Card>
            </section>

            <Card className="mt-6 p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-ink">Scams caught, by kind</h2>
              <ul className="mt-4 flex flex-col gap-3.5">
                {(Object.entries(t.scams_caught_by_type) as [ScamType, Rate][])
                  .sort((a, b) => (b[1].value ?? 0) - (a[1].value ?? 0))
                  .map(([type, rate]) => <Bar key={type} label={SCAM_TYPE_LABEL[type]} rate={rate} />)}
              </ul>
              <p className="mt-4 text-xs text-ink-3">Small groups: one message more or less changes these bars a lot.</p>
            </Card>

            <details className="group mt-6 rounded-xl border border-line bg-surface px-5 sm:px-6">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 font-medium text-ink">
                <span className="flex items-center gap-2"><FlaskConical className="size-5 text-ink-3" aria-hidden /> How we tested, and the limits</span>
                <span className="text-lg leading-none transition-transform duration-200 group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <div className="border-t border-line py-4 text-[15px] text-ink-2">
                <p>
                  The checker learned from {t.training_messages} example messages. The test messages are kept in a separate file and are never used
                  for learning, and an automatic check makes sure none of them is a near-copy of a learning example. Every change to the
                  checker is re-tested before it goes live, and the update is blocked if these numbers get worse.
                </p>
                <ul className="mt-3 list-disc space-y-1.5 pl-5">
                  {t.limits.map((l) => <li key={l}>{l}</li>)}
                  <li>“Likely between” is a 95% confidence range: with this many test messages, the true rate is very probably inside it.</li>
                </ul>
              </div>
            </details>
          </>
        )}

        <div className="mt-10"><HelplineNote /></div>
      </main>
    </div>
  )
}
