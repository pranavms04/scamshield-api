import { ArrowRight, ClipboardPaste, Flag, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HelplineNote, Logo, TrustStrip } from '../components/brand'
import { useFeedback } from '../components/feedback'
import { SiteLinks } from '../components/InfoLayout'
import { Preferences } from '../components/Preferences'
import { ButtonLink } from '../components/ui'
import { VerdictPanel } from '../components/Verdict'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { SCAM_TYPE_HINT, SCAM_TYPE_LABEL } from '../lib/format'
import type { CheckResponse, ScamType } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

// An example result, rendered by the same component the app uses.
const SPECIMEN: CheckResponse = {
  risk_score: 0.86,
  verdict: 'high_risk',
  detected_entities: { url: ['bit.ly/sbi-kyc-upd'] },
  signals: {
    classifier_probability: 0.91,
    rule_flags: ['Tries to rush you ("blocked today", "act now")', 'Asks you to update KYC, PAN or Aadhaar', 'Has a short or unusual link'],
    reputation: [{ type: 'url', value: 'bit.ly/sbi-kyc-upd', known: true, verified_reports: 4, pending_reports: 1, reputation_score: 0.86, top_scam_type: 'kyc_update' }],
    similar_scams: [],
  },
  explanation: {
    scam_type: 'kyc_update', red_flags: [], source: 'rules',
    advice: 'Banks never ask you to update KYC through a link in an SMS. If you’re worried, call the number on the back of your card.',
  },
  cached: false,
  latency_ms: 142,
}

const STEPS = [
  { icon: <ClipboardPaste className="size-5" aria-hidden />, title: 'Paste it', body: 'Copy the message, number, UPI ID or link you got, and paste it in.' },
  { icon: <ShieldCheck className="size-5" aria-hidden />, title: 'Get a clear answer', body: 'Looks safe, be careful, or scam alert. Plus what you should do.' },
  { icon: <Flag className="size-5" aria-hidden />, title: 'Warn others', body: 'Report scams you get. Once our team confirms it, others get a warning too.' },
]

const RULES = [
  'No bank, RBI or government office will ever ask for your OTP, UPI PIN or CVV.',
  'You never need to enter your UPI PIN to receive money.',
  '“Account blocked today” or “police case” is a trick to rush you. Stop and think.',
  'Real jobs never ask you to pay a fee to join.',
  'Never install an app (like AnyDesk or an APK file) because a caller asked you to.',
]

const FAQ = [
  { q: 'Is ScamShield free?', a: 'Yes. Checking and reporting are free for everyone.' },
  { q: 'Do you save the messages I check?', a: 'No. We don’t save the message you check. We only save a message if you add it to a report yourself.' },
  { q: 'If it says “Looks safe”, is it 100% safe?', a: 'Not always. It means we found no warning signs and no reports. New scams appear every day, so never share an OTP or PIN.' },
  { q: 'Who can see my reports?', a: 'Only our team. Other people can see that a number was reported, but never who reported it.' },
  { q: 'I already paid a scammer. What do I do?', a: 'Call 1930 right away and file a complaint at cybercrime.gov.in. Then call your bank. The sooner you report, the better the chance of getting your money back.' },
]

const FEATURED: ScamType[] = ['kyc_update', 'fake_job', 'upi_collect', 'delivery', 'impersonation', 'loan_app']

export default function LandingPage() {
  usePageTitle(null)
  const { t } = useI18n()
  const { user } = useAuth()
  const feedback = useFeedback()
  const start = '/app' // anyone can check, no account needed
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1160px] 2xl:max-w-[1280px] items-center justify-between gap-2 px-4 sm:px-8">
        <Link to="/" aria-label="ScamShield home"><Logo /></Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main">
          <a href="#how" className="hidden h-10 items-center rounded-md px-3 text-sm text-ink-2 hover:text-ink md:flex">How it works</a>
          <a href="#faq" className="hidden h-10 items-center rounded-md px-3 text-sm text-ink-2 hover:text-ink md:flex">FAQ</a>
          <Link to="/accuracy" className="hidden h-10 items-center rounded-md px-3 text-sm text-ink-2 hover:text-ink md:flex">Accuracy</Link>
          <Link to="/help" className="hidden h-10 items-center rounded-md px-3 text-sm text-ink-2 hover:text-ink lg:flex">Help</Link>
          <Preferences compact />
          {user ? (
            <ButtonLink to="/app" size="sm">Open app</ButtonLink>
          ) : (
            <>
              <Link to="/login" className="flex h-10 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-ink hover:bg-sunken">{t('nav.sign_in')}</Link>
              <ButtonLink to="/register" size="sm"><span className="sm:hidden">Sign up</span><span className="hidden sm:inline">{t('nav.create_account')}</span></ButtonLink>
            </>
          )}
        </nav>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-[1160px] 2xl:max-w-[1280px] gap-12 px-5 pt-8 pb-20 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:items-center lg:pt-14">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-sm font-medium text-brand-ink">{t('land.badge')}</p>
            <h1 className="mt-5 max-w-[16ch] text-[34px] leading-[1.1] font-semibold text-ink sm:text-[46px] lg:text-[52px]">
              {t('land.h1')}
            </h1>
            <p className="mt-5 max-w-[52ch] text-lg text-ink-2">
              {t('land.sub')}
            </p>
            <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap">
              <ButtonLink to={start}>{t('land.cta_check')} <ArrowRight className="size-4" aria-hidden /></ButtonLink>
              <ButtonLink to="/app/report" variant="secondary">{t('land.cta_report')}</ButtonLink>
            </div>
            <TrustStrip className="mt-8" />
          </div>

          <div>
            <div className="mb-3 rounded-[14px] rounded-bl-sm border border-line bg-surface p-4 shadow-card">
              <p className="text-[11px] font-medium text-ink-3">VM-SBIBNK · SMS</p>
              <p className="mt-1 text-[15px] leading-relaxed text-ink">
                Dear customer your SBI KYC has expired. Update immediately at bit.ly/sbi-kyc-upd or your account will be blocked today.
              </p>
            </div>
            <div className="pointer-events-none select-none" aria-label="Example result">
              <VerdictPanel result={SPECIMEN} preview />
            </div>
            <p className="mt-2 text-center text-xs text-ink-3">An example answer. The sender name looks real, but the link is fake.</p>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-6 border-y border-line bg-surface">
          <div className="mx-auto max-w-[1160px] 2xl:max-w-[1280px] px-5 py-16 sm:px-8">
            <h2 className="text-[26px] leading-tight font-semibold text-ink sm:text-[28px]">How it works</h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">{s.icon}</span>
                  <div>
                    <p className="font-mono text-xs text-ink-3">Step {i + 1}</p>
                    <h3 className="mt-0.5 text-lg font-semibold text-ink">{s.title}</h3>
                    <p className="mt-1 text-ink-2">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Scam types + golden rules */}
        <section className="mx-auto grid max-w-[1160px] 2xl:max-w-[1280px] gap-14 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <h2 className="text-[26px] leading-tight font-semibold text-ink sm:text-[28px]">Common scams in India</h2>
            <p className="mt-3 text-ink-2">Got something like this? Check it before you reply.</p>
            <dl className="mt-8 grid gap-x-10 sm:grid-cols-2">
              {FEATURED.map((t) => (
                <div key={t} className="border-t border-line py-4">
                  <dt className="font-medium text-ink">{SCAM_TYPE_LABEL[t]}</dt>
                  <dd className="mt-1 text-sm text-ink-2">{SCAM_TYPE_HINT[t]}</dd>
                </div>
              ))}
            </dl>
          </div>
          <aside className="self-start rounded-xl bg-brand p-7 text-paper">
            <h2 className="text-xl font-semibold">5 rules to stay safe</h2>
            <ol className="mt-5 space-y-4">
              {RULES.map((r, i) => (
                <li key={r} className="grid grid-cols-[28px_1fr] gap-2">
                  <span className="font-mono text-sm text-paper/55">0{i + 1}</span>
                  <span className="text-paper/90">{r}</span>
                </li>
              ))}
            </ol>
          </aside>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-6 border-t border-line">
          <div className="mx-auto grid max-w-[1160px] 2xl:max-w-[1280px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[320px_1fr]">
            <div>
              <h2 className="text-[26px] leading-tight font-semibold text-ink sm:text-[28px]">Common questions</h2>
              <p className="mt-3 text-ink-2">Remember: never share an OTP or PIN, and always call the company on its official number.</p>
            </div>
            <div className="divide-y divide-line border-y border-line">
              {FAQ.map((f) => (
                <details key={f.q} className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-ink">
                    {f.q}
                    <span className="text-xl leading-none text-ink-3 transition-transform duration-200 group-open:rotate-45" aria-hidden>+</span>
                  </summary>
                  <p className="pb-5 text-ink-2">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final call to action */}
        <section className="mx-auto max-w-[1160px] 2xl:max-w-[1280px] px-5 pb-20 sm:px-8">
          <div className="flex flex-col items-start gap-5 rounded-xl border border-line bg-surface p-8 shadow-card sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-ink">Not sure about a message?</h2>
              <p className="mt-1 text-ink-2">Checking takes less than a minute, and it’s free.</p>
            </div>
            <ButtonLink to={start}>Check it now <ArrowRight className="size-4" aria-hidden /></ButtonLink>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-[1160px] 2xl:max-w-[1280px] gap-8 px-5 py-10 sm:px-8 md:grid-cols-[1fr_380px] md:items-start">
          <div>
            <Logo />
            <p className="mt-3 max-w-md text-sm text-ink-2">
              An independent project. ScamShield is not affiliated with any bank, the RBI, NPCI or the Government of India.
            </p>
            <button onClick={feedback.open} className="mt-4 inline-flex min-h-10 items-center text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover cursor-pointer">
              Send us feedback
            </button>
            <SiteLinks className="mt-3" />
          </div>
          <HelplineNote />
        </div>
      </footer>
    </div>
  )
}
