import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Flag, Search, ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, InputField, PageHeader, Skeleton } from '../components/ui'
import { EntityValue } from '../components/Verdict'
import { ApiError, api, qs } from '../lib/api'
import { ENTITY_LABEL, ENTITY_PLACEHOLDER } from '../lib/format'
import type { EntityReputation, EntityType } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

const TYPES: EntityType[] = ['phone', 'upi', 'url']

export default function LookupPage() {
  usePageTitle('Look up a number')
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
    if (v.length < 3) return setClientError(`Please type the ${ENTITY_LABEL[type].toLowerCase()}.`)
    setClientError(undefined)
    setParams({ type, value: v })
  }

  const rep = lookup.data
  return (
    <>
      <PageHeader
        title="Look up a number, UPI ID or link"
        description="See if other people reported it as a scam before you call back, pay or click."
      />
      <Card className="p-5 sm:p-6">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div role="radiogroup" aria-label="What do you want to look up?" className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={type === t}
                onClick={() => { setType(t); setClientError(undefined) }}
                className={clsx(
                  'h-9 rounded-full border px-4 text-sm font-medium transition-colors duration-150 cursor-pointer',
                  type === t ? 'border-brand bg-brand text-white' : 'border-line-strong text-ink-2 hover:bg-sunken hover:text-ink',
                )}
              >
                {ENTITY_LABEL[t]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <InputField
              label={ENTITY_LABEL[type]}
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
            <Button type="submit" icon={<Search className="size-4" />} className="w-full sm:mt-[30px] sm:w-auto" loading={lookup.isFetching}>Look up</Button>
          </div>
        </form>
      </Card>

      <div className="mt-6" aria-live="polite">
        {lookup.isFetching && !rep && <Skeleton className="h-36 w-full rounded-xl" />}
        {err && err.status !== 422 && <Alert tone="danger" title="We couldn’t look this up">{err.message}</Alert>}
        {rep && (
          <Card className="animate-rise overflow-hidden">
            <div className={clsx('flex items-start gap-4 p-5 sm:p-6', rep.verified_reports ? 'bg-danger-soft' : rep.pending_reports ? 'bg-warn-soft' : '')}>
              <div className={clsx('mt-0.5', rep.verified_reports ? 'text-danger' : rep.pending_reports ? 'text-warn' : 'text-ink-3')}>
                {rep.verified_reports ? <ShieldAlert className="size-6" aria-hidden /> : <ShieldQuestion className="size-6" aria-hidden />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-ink">
                  {rep.verified_reports ? 'Scam alert: people reported this' : rep.pending_reports ? 'Reported, still being checked' : 'No reports found'}
                </h2>
                <div className="mt-2"><EntityValue type={rep.type} value={rep.value} /></div>
              </div>
            </div>
            <dl className="grid grid-cols-2 divide-x divide-line border-t border-line text-center">
              <div className="p-4"><dt className="text-xs text-ink-3">Confirmed reports</dt><dd className="mt-1 font-mono text-lg tabular">{rep.verified_reports}</dd></div>
              <div className="p-4"><dt className="text-xs text-ink-3">Being checked</dt><dd className="mt-1 font-mono text-lg tabular">{rep.pending_reports}</dd></div>
            </dl>
            <div className="flex flex-col gap-3 border-t border-line bg-paper p-5 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p>
                {rep.verified_reports > 0
                  ? 'Don’t pay, reply or share any code with this number, UPI ID or link. Block it.'
                  : rep.pending_reports > 0
                    ? 'Our team is still checking these reports. Be careful until then.'
                    : 'Nobody has reported it yet. That doesn’t mean it’s safe, because scammers change numbers often.'}
              </p>
              <Button variant="secondary" icon={<Flag className="size-4" />} className="w-full sm:w-auto"
                onClick={() => navigate('/app/report', { state: { entity_type: rep.type, entity_value: rep.value } })}>
                Report it
              </Button>
            </div>
          </Card>
        )}
      </div>
    </>
  )
}
