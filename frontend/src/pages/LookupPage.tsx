import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Flag, Link2, PhoneMissed, Search, ShieldAlert, ShieldQuestion, Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, InputField, PageHeader } from '../components/ui'
import { SlowNotice } from '../components/SlowNotice'
import { EntityValue, LinkSigns } from '../components/Verdict'
import { ApiError, api, qs } from '../lib/api'
import { ENTITY_PLACEHOLDER, formatDate } from '../lib/format'
import { useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/locales/en'
import type { EntityReputation, EntityType } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

const TYPES: EntityType[] = ['phone', 'upi', 'url']
const TYPE_KEY: Record<EntityType, MessageKey> = { phone: 'check.phone', upi: 'check.upi', url: 'check.link' }

export default function LookupPage() {
  const { t } = useI18n()
  usePageTitle(t('nav.lookup'))
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const qType = (params.get('type') as EntityType) || 'phone'
  const qValue = params.get('value') ?? ''
  const [type, setType] = useState<EntityType>(TYPES.includes(qType) ? qType : 'phone')
  const [value, setValue] = useState(qValue)
  const [clientError, setClientError] = useState<string>()

  // The URL is the source of truth, so results are shareable and the back button works
  const lookup = useQuery({
    queryKey: ['lookup', qType, qValue],
    queryFn: () => api.get<EntityReputation>(`/v1/entities/lookup${qs({ type: qType, value: qValue })}`),
    enabled: qValue.length >= 3,
  })
  const err = lookup.error instanceof ApiError ? lookup.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const v = value.trim()
    if (v.length < 3) return setClientError(t('check.err_details'))
    setClientError(undefined)
    setParams({ type, value: v })
  }

  const rep = lookup.data
  const listings = rep?.listings ?? []
  const link = rep?.link_check ?? null
  const danger = !!rep && (rep.verified_reports > 0 || listings.length > 0 || (link?.score ?? 0) >= 0.7)
  const careful = !danger && !!rep && (rep.pending_reports > 0 || (link?.score ?? 0) >= 0.4)
  return (
    <>
      <PageHeader
        title={t('lookup.title')}
        description={t('lookup.desc')}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
      <div className="flex flex-col gap-4 lg:sticky lg:top-8">
      <Card className="p-5 sm:p-6">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div role="radiogroup" aria-label="What do you want to look up?" className="flex flex-wrap gap-2">
            {TYPES.map((ty) => (
              <button
                key={ty}
                type="button"
                role="radio"
                aria-checked={type === ty}
                onClick={() => { setType(ty); setClientError(undefined) }}
                className={clsx(
                  'h-9 rounded-full border px-4 text-sm font-medium transition-colors duration-150 cursor-pointer',
                  type === ty ? 'border-brand bg-brand text-white' : 'border-line-strong text-ink-2 hover:bg-sunken hover:text-ink',
                )}
              >
                {t(TYPE_KEY[ty])}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start lg:flex-col lg:items-stretch">
            <InputField
              label={t(TYPE_KEY[type])}
              className="flex-1"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={ENTITY_PLACEHOLDER[type]}
              mono
              maxLength={500}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              inputMode={type === 'phone' ? 'tel' : type === 'url' ? 'url' : 'text'}
              error={clientError ?? err?.fieldMessage('value')}
            />
            <Button type="submit" icon={<Search className="size-4" />} className="w-full sm:mt-[30px] sm:w-auto lg:mt-0 lg:w-full" loading={lookup.isFetching}>{t('lookup.button')}</Button>
          </div>
        </form>
        <SlowNotice pending={lookup.isFetching} className="mt-4" />
      </Card>
      <WhenToLookUp />
      </div>

      <div aria-live="polite">
        {!rep && !err && <LookupPlaceholder loading={lookup.isFetching} />}
        {err && err.status !== 422 && <Alert tone="danger" title={t('check.couldnt_check')}>{err.message}</Alert>}
        {rep && (
          <Card className="animate-rise overflow-hidden">
            <div className={clsx('flex items-start gap-4 p-5 sm:p-6', danger ? 'bg-danger-soft' : careful ? 'bg-warn-soft' : '')}>
              <div className={clsx('mt-0.5', danger ? 'text-danger' : careful ? 'text-warn' : 'text-ink-3')}>
                {danger ? <ShieldAlert className="size-6" aria-hidden /> : <ShieldQuestion className="size-6" aria-hidden />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-ink">
                  {t(rep.verified_reports ? 'lookup.h_reported'
                    : listings.length ? 'lookup.h_listed'
                    : danger ? 'lookup.h_fake_link'
                    : rep.pending_reports ? 'lookup.h_pending'
                    : careful ? 'lookup.h_careful_link' : 'lookup.h_none')}
                </h2>
                <div className="mt-2"><EntityValue type={rep.type} value={rep.value} /></div>
              </div>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-line border-t border-line text-center">
              <div className="p-4"><dt className="text-xs text-ink-3">{t('lookup.confirmed')}</dt><dd className="mt-1 font-mono text-lg tabular">{rep.verified_reports}</dd></div>
              <div className="p-4"><dt className="text-xs text-ink-3">{t('lookup.being_checked')}</dt><dd className="mt-1 font-mono text-lg tabular">{rep.pending_reports}</dd></div>
              <div className="p-4"><dt className="text-xs text-ink-3">{t('lookup.databases')}</dt><dd className="mt-1 font-mono text-lg tabular">{listings.length}</dd></div>
            </dl>
            {link && link.signs.length > 0 && (
              <div className="border-t border-line px-5 py-4 sm:px-6">
                <h3 className="text-sm font-semibold text-ink">{t('lookup.signs_title')}</h3>
                <LinkSigns checks={[link]} />
              </div>
            )}
            {listings.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {listings.map((x) => (
                  <li key={x.source} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <span>
                      <span className="font-medium text-ink">{t('rep.listed', { source: x.source })}</span>
                      {x.threat && <span className="text-ink-2"> · {x.threat}</span>}
                      <span className="block text-xs text-ink-3">
                        {x.kind === 'trusted' ? 'Trusted list added by our team' : 'Public scam-link database, updated automatically'} · last seen {formatDate(x.last_seen)}
                      </span>
                    </span>
                    {x.reference && (
                      <a href={x.reference} target="_blank" rel="noreferrer noopener" className="shrink-0 font-medium text-brand underline underline-offset-2">
                        Source
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-col gap-3 border-t border-line bg-paper p-5 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p>
                {t(danger ? 'lookup.adv_danger'
                  : careful && link && (link.score >= 0.4) ? 'lookup.adv_link'
                  : rep.pending_reports > 0 ? 'lookup.adv_pending' : 'lookup.adv_none')}
              </p>
              <Button variant="secondary" icon={<Flag className="size-4" />} className="w-full sm:w-auto"
                onClick={() => navigate('/app/report', { state: { entity_type: rep.type, entity_value: rep.value } })}>
                {t('lookup.report')}
              </Button>
            </div>
          </Card>
        )}
      </div>
      </div>
    </>
  )
}

function LookupPlaceholder({ loading }: { loading: boolean }) {
  const { t } = useI18n()
  return (
    <div className={clsx('rounded-xl border border-dashed border-line-strong px-6 py-12 text-center', loading && 'animate-pulse')}>
      <Search className="mx-auto size-8 text-ink-3" aria-hidden />
      <p className="mt-3 font-semibold text-ink">{t(loading ? 'check.checking' : 'lookup.answer_here')}</p>
      <ul className="mx-auto mt-4 max-w-xs space-y-1.5 text-left text-sm text-ink-2">
        <li>· {t('lookup.point_confirmed')}</li>
        <li>· {t('lookup.point_count')}</li>
        <li>· {t('lookup.point_pending')}</li>
        <li>· {t('lookup.point_next')}</li>
      </ul>
    </div>
  )
}

/** Short, practical prompts: when is a lookup worth it? Fills the column under the form on wide screens. */
function WhenToLookUp() {
  const { t } = useI18n()
  const items = [
    { icon: <PhoneMissed className="size-4" aria-hidden />, text: t('lookup.when_call') },
    { icon: <Wallet className="size-4" aria-hidden />, text: t('lookup.when_upi') },
    { icon: <Link2 className="size-4" aria-hidden />, text: t('lookup.when_link') },
  ]
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-ink">{t('lookup.when_title')}</h2>
      <ul className="mt-3 flex flex-col gap-2.5 text-[15px] text-ink-2">
        {items.map((i) => (
          <li key={i.text} className="flex items-start gap-2.5">
            <span className="mt-0.5 text-brand">{i.icon}</span>{i.text}
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-line pt-3 text-sm text-ink-3"><Link to="/app" className="font-medium text-brand underline underline-offset-2">{t('lookup.whole_message')}</Link></p>
    </Card>
  )
}
