import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { AlertTriangle, Ban, CheckCircle2, Copy, Link2, Lock, MessageSquareText, Phone, PhoneCall, ShieldAlert, ShieldCheck, ShieldQuestion, Wallet, XCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { pct, prettyPhone } from '../lib/format'
import { flagText, scamTypeText, signText, useI18n, type T } from '../lib/i18n'
import type { MessageKey } from '../lib/locales/en'
import { checkedSources, isUnknownResult } from '../lib/verdictHelpers'
import { ReadAloud } from './ReadAloud'
import type { CheckResponse, LinkCheck, EntityReputation, EntityType, Verdict } from '../lib/types'

/* ------------------------------------------------------------------
   The result panel: the answer first, in big plain words, then simple
   next steps, then the reasons. Colour always comes with an icon + text.
   ------------------------------------------------------------------ */

const TONE: Record<Verdict, { text: string; soft: string; ring: string; icon: ReactNode }> = {
  high_risk: { text: 'text-danger', soft: 'bg-danger-soft', ring: 'border-danger/25', icon: <ShieldAlert className="size-7" aria-hidden /> },
  suspicious: { text: 'text-warn', soft: 'bg-warn-soft', ring: 'border-warn/25', icon: <AlertTriangle className="size-7" aria-hidden /> },
  likely_safe: { text: 'text-safe', soft: 'bg-safe-soft', ring: 'border-safe/25', icon: <ShieldCheck className="size-7" aria-hidden /> },
}

const STEPS: Record<Verdict | 'unknown', { icon: ReactNode; text: MessageKey }[]> = {
  high_risk: [
    { icon: <Ban className="size-4" />, text: 'step.dont_click' },
    { icon: <Lock className="size-4" />, text: 'step.never_share' },
    { icon: <XCircle className="size-4" />, text: 'step.dont_send' },
    { icon: <PhoneCall className="size-4" />, text: 'step.call_1930' },
  ],
  suspicious: [
    { icon: <PhoneCall className="size-4" />, text: 'step.call_official' },
    { icon: <Lock className="size-4" />, text: 'step.never_share' },
    { icon: <Ban className="size-4" />, text: 'step.dont_click_until_sure' },
  ],
  likely_safe: [
    { icon: <Lock className="size-4" />, text: 'step.still_never_share' },
  ],
  /*
   * Checking only a number, UPI ID or link that nobody has reported gives a 0 score, but that means "unknown", not
   * "safe": scammers switch numbers all the time. Say so, instead of a green "No warning signs found".
   */
  unknown: [
    { icon: <Lock className="size-4" />, text: 'step.never_share_whoever' },
    { icon: <XCircle className="size-4" />, text: 'step.dont_pay_to_receive' },
    { icon: <MessageSquareText className="size-4" />, text: 'step.check_text_too' },
  ],
}

export const isUnknown = isUnknownResult

/** Three-part scale: Safe / Careful / Scam, matching the API's 40 and 70 cut-offs. */
export function RiskScale({ score }: { score: number }) {
  const { t } = useI18n()
  const value = Math.round(score * 100)
  return (
    <div>
      <div className="relative h-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={`${t('result.overall_score')}: ${value} ${t('result.out_of')}`}>
        <div className="absolute inset-0 flex gap-1 overflow-hidden rounded-full">
          <div className="h-full bg-safe/30" style={{ width: '40%' }} />
          <div className="h-full bg-warn/30" style={{ width: '30%' }} />
          <div className="h-full bg-danger/30" style={{ width: '30%' }} />
        </div>
        <div
          className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-surface bg-ink shadow-card transition-[left] duration-500"
          style={{ left: `${Math.min(97, Math.max(3, value))}%` }}
          aria-hidden
        />
      </div>
      <div className="mt-2 grid grid-cols-[40%_30%_30%] text-xs font-medium text-ink-3" aria-hidden>
        <span>{t('scale.safe')}</span>
        <span>{t('scale.careful')}</span>
        <span className="text-right">{t('scale.scam')}</span>
      </div>
    </div>
  )
}

function ReasonRow({ label, detail, value, max = 1 }: { label: string; detail: string; value: number | null; max?: number }) {
  const { t } = useI18n()
  const ratio = value === null ? 0 : Math.min(1, value / max)
  const level = t(value === null ? 'level.not_used' : ratio >= 0.7 ? 'level.strong' : ratio >= 0.4 ? 'level.some' : 'level.weak')
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="text-xs text-ink-3">{detail}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-sunken sm:block" aria-hidden>
          <div className="h-full rounded-full bg-ink-2" style={{ width: `${ratio * 100}%` }} />
        </div>
        <span className="w-16 text-right text-xs font-medium text-ink-2">{level}</span>
      </div>
    </div>
  )
}

const ENTITY_ICON: Record<EntityType, ReactNode> = {
  phone: <Phone className="size-3.5" aria-hidden />,
  upi: <Wallet className="size-3.5" aria-hidden />,
  url: <Link2 className="size-3.5" aria-hidden />,
}

export function EntityValue({ type, value }: { type: EntityType; value: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const shown = type === 'phone' ? prettyPhone(value) : value
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-paper py-0.5 pr-0.5 pl-2 font-mono text-[13px] text-ink">
      <span className="text-ink-3">{ENTITY_ICON[type]}</span>
      <span className="truncate">{shown}</span>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          })
        }}
        className="flex size-8 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-sunken hover:text-ink cursor-pointer"
        aria-label={copied ? t('copy.done') : `${t('copy.button')} ${t(`check.${type === 'url' ? 'link' : type}` as MessageKey)}`}
        title={copied ? t('copy.done') : t('copy.button')}
      >
        {copied ? <CheckCircle2 className="size-3.5 text-safe" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  )
}

/** Warning signs in links, grouped per link. Credits Google when its Safe Browsing list was the source (required). */
export function LinkSigns({ checks }: { checks: LinkCheck[] }) {
  const { t } = useI18n()
  return (
    <div className="mt-3 flex flex-col gap-3">
      {checks.map((c) => (
        <div key={c.url} className="rounded-lg border border-line bg-paper px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
            <Link2 className="size-3.5 shrink-0 text-ink-3" aria-hidden />
            <span className="min-w-0 truncate font-mono text-[13px]">{c.url}</span>
          </p>
          {c.expanded_to && <p className="mt-1 text-xs text-ink-3">{t('result.short_link_leads')} <span className="font-mono">{c.expanded_to}</span></p>}
          <ul className="mt-1.5 flex flex-col gap-1">
            {c.signs.map((s) => (
              <li key={s.code + s.label} className="flex items-start gap-2 text-[15px] text-ink-2">
                <AlertTriangle className={clsx('mt-1 size-4 shrink-0', s.code === 'safe_browsing' ? 'text-danger' : 'text-warn')} aria-hidden />
                {signText(s, t)}
              </li>
            ))}
          </ul>
          {c.attribution && (
            <p className="mt-1.5 text-xs text-ink-3">
              <a href="https://developers.google.com/safe-browsing/v4/advisory" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">{c.attribution}</a>
              {' '}· {t('result.google_not_perfect')}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

export function ReputationLine({ rep }: { rep: EntityReputation }) {
  const { t } = useI18n()
  const listing = rep.listings?.[0]
  if (rep.verified_reports > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-danger">
        <ShieldAlert className="size-4 shrink-0" aria-hidden />
        {rep.verified_reports > 1 ? t('rep.reported', { n: rep.verified_reports }) : t('rep.reported_one')}
        {listing && <span className="font-normal">· {t('rep.listed', { source: listing.source })}</span>}
      </span>
    )
  }
  if (listing) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-danger">
        <ShieldAlert className="size-4 shrink-0" aria-hidden />
        {t('rep.listed', { source: listing.source })}{listing.threat ? ` (${listing.threat})` : ''}
      </span>
    )
  }
  if (rep.pending_reports > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-warn">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        {t('rep.pending', { n: rep.pending_reports })}
      </span>
    )
  }
  return <span className="text-sm text-ink-3">{t('rep.none')}</span>
}

/**
 * compact: no "how we checked" details (used inside small spaces).
 * preview: the answer, the meter and the reasons only; for the home page example, where the full panel is
 * twice as tall as the text beside it.
 */
export function VerdictPanel({ result, compact, preview, actions }: {
  result: CheckResponse; compact?: boolean; preview?: boolean
  /** Buttons shown right under the answer (Report it, Warn my family, Call 1930) */
  actions?: ReactNode
}) {
  const { t } = useI18n()
  compact = compact || preview
  const unknown = isUnknown(result)
  const tone = unknown
    ? { text: 'text-ink-2', soft: 'bg-sunken', ring: 'border-line', icon: <ShieldQuestion className="size-7" aria-hidden /> }
    : TONE[result.verdict]
  const kind = unknown ? 'unknown' : result.verdict
  const steps = STEPS[kind]
  const { signals, explanation } = result
  const maxRep = Math.max(0, ...signals.reputation.map((r) => r.reputation_score))
  const topSim = signals.similar_scams[0]?.similarity ?? null
  const entities = Object.entries(result.detected_entities) as [EntityType, string[]][]
  const reps = new Map(signals.reputation.map((r) => [`${r.type}:${r.value}`, r]))
  const linkSigns = (signals.link_checks ?? []).filter((c) => c.signs.length > 0)
  const sources = checkedSources(result, t)
  /** The words "Read aloud" speaks: the answer, what to do, and why. */
  const spoken = (tr: T) => [
    tr(`verdict.label.${kind}`), tr(`verdict.headline.${kind}`), tr(`verdict.sub.${kind}`),
    tr('result.what_to_do'), ...steps.map((s) => tr(s.text)),
    ...(signals.rule_flags.length || linkSigns.length ? [tr('result.why')] : []),
    ...signals.rule_flags.map((f) => flagText(f, tr)),
    ...linkSigns.flatMap((c) => c.signs.map((s) => signText(s, tr))),
  ].map((x) => x.replace(/[.!?।]?$/, '.')).join(' ')

  return (
    <article className={clsx('animate-rise overflow-hidden rounded-xl border bg-surface shadow-card', tone.ring)} aria-live="polite">
      {/* 1. The answer */}
      <div className={clsx('px-5 py-5 sm:px-6', tone.soft)}>
        <div className="flex items-start gap-3 sm:gap-4">
          <div className={clsx('shrink-0', tone.text)}>{tone.icon}</div>
          <div className="min-w-0 flex-1">
            <p className={clsx('text-sm font-semibold', tone.text)}>{t(`verdict.label.${kind}`)}</p>
            <h2 className="mt-0.5 text-xl font-semibold text-ink sm:text-2xl">{t(`verdict.headline.${kind}`)}</h2>
            <p className="mt-1 text-ink-2">{t(`verdict.sub.${kind}`)}</p>
            {!preview && <div className="mt-3"><ReadAloud build={spoken} resetKey={result} /></div>}
          </div>
        </div>
      </div>

      {/* The words above are the answer; the scale shows it at a glance. The number itself is in "How we checked". */}
      {!unknown && <div className="px-5 pt-5 sm:px-6"><RiskScale score={result.risk_score} /></div>}

      {actions && <div className="mx-5 mt-5 sm:mx-6">{actions}</div>}

      {!preview && sources.length > 0 && (
        <p className="mx-5 mt-4 text-xs text-ink-3 sm:mx-6">
          <span className="font-medium text-ink-2">{t('result.what_we_checked')}</span> {sources.join(' · ')}
        </p>
      )}

      {!preview && (<>
      {/* 2. What to do */}
      <section className="mx-5 mt-6 sm:mx-6">
        <h3 className="font-semibold text-ink">{t('result.what_to_do')}</h3>
        <ul className="mt-2 grid gap-2">
          {steps.map((s) => (
            <li key={s.text} className="flex items-start gap-2.5 rounded-lg bg-paper px-3 py-2.5 text-[15px] text-ink">
              <span className={clsx('mt-0.5 shrink-0', result.verdict === 'likely_safe' && !unknown ? 'text-safe' : tone.text)} aria-hidden>{s.icon}</span>
              {t(s.text)}
            </li>
          ))}
        </ul>
        {explanation?.source === 'llm' && result.verdict !== 'likely_safe' && (
          <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{explanation.advice}</p>
        )}
      </section>

      </>)}

      {/* 3. Why */}
      {(signals.rule_flags.length > 0 || linkSigns.length > 0) && (
        <section className="mx-5 mt-6 sm:mx-6">
          <h3 className="font-semibold text-ink">{t('result.why')}</h3>
          {explanation && explanation.scam_type !== 'other' && (
            <p className="mt-1 text-sm text-ink-2">{t('result.looks_like', { type: scamTypeText(explanation.scam_type, t) })}</p>
          )}
          {signals.rule_flags.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {signals.rule_flags.map((f) => (
                <li key={f} className="flex items-start gap-2 text-[15px] text-ink-2">
                  <AlertTriangle className="mt-1 size-4 shrink-0 text-warn" aria-hidden />
                  {flagText(f, t)}
                </li>
              ))}
            </ul>
          )}
          {linkSigns.length > 0 && <LinkSigns checks={linkSigns} />}
        </section>
      )}

      {/* 4. Numbers, UPI IDs and links */}
      {!preview && entities.length > 0 && (
        <section className="mx-5 mt-6 sm:mx-6">
          <h3 className="font-semibold text-ink">{t('result.found')}</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {entities.flatMap(([type, values]) => values.map((v) => {
              const rep = reps.get(`${type}:${v}`)
              return (
                <li key={`${type}:${v}`} className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <EntityValue type={type} value={v} />
                  {rep && <ReputationLine rep={rep} />}
                </li>
              )
            }))}
          </ul>
        </section>
      )}

      {/* 5. Details for the curious */}
      {!compact && (
        <details className="group mx-5 mt-6 border-t border-line sm:mx-6">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between py-3 text-sm font-medium text-brand hover:text-brand-hover">
            {t('result.how_checked')}
            <span className="text-lg leading-none transition-transform duration-200 group-open:rotate-45" aria-hidden>+</span>
          </summary>
          <p className="flex items-baseline justify-between border-t border-line py-3 text-sm">
            <span className="text-ink-2">{t('result.overall_score')}</span>
            <span className="font-mono text-ink tabular">{pct(result.risk_score)} <span className="text-ink-3">{t('result.out_of')}</span></span>
          </p>
          <div className="divide-y divide-line border-t border-line">
            <ReasonRow label={t('reason.pattern')} detail={t('reason.pattern_d')} value={signals.classifier_probability} />
            <ReasonRow label={t('reason.signs')} detail={t('reason.signs_d', { n: signals.rule_flags.length })} value={signals.rule_flags.length} max={3} />
            <ReasonRow label={t('reason.match')} detail={t('reason.match_d')} value={topSim} />
            <ReasonRow label={t('reason.reports')} detail={t('reason.reports_d')} value={signals.reputation.length ? maxRep : null} />
          </div>
          <p className="pt-3 pb-1 text-xs text-ink-3">
            {t('result.always_alert')}
          </p>
          <Link to="/accuracy" className="inline-flex min-h-10 items-center text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover">
            {t('nav.accuracy')}
          </Link>
        </details>
      )}

      {/* 6. Similar scams */}
      {!compact && signals.similar_scams.length > 0 && (
        <section className="mx-5 mt-4 sm:mx-6">
          <h3 className="font-semibold text-ink">{t('result.similar')}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {signals.similar_scams.slice(0, 2).map((s, i) => (
              <li key={i} className="rounded-lg border-l-4 border-line-strong bg-paper px-3 py-2">
                <p className="text-sm text-ink-2">“{s.text}”</p>
                <p className="mt-1 text-xs text-ink-3">{scamTypeText(s.scam_type, t)} · {t('result.similar_pct', { pct: pct(s.similarity) })}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="mt-6 flex items-center gap-2 border-t border-line bg-paper px-5 py-3 text-xs text-ink-3 sm:px-6">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        <span>{t('result.private')}</span>
      </footer>
    </article>
  )
}
