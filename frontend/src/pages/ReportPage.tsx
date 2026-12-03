import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Lock, Send } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { takeReportDraft } from '../lib/recent'
import { HelplineNote } from '../components/brand'
import { useToast } from '../components/toast'
import { Alert, Button, Card, InputField, PageHeader, TextareaField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { ENTITY_LABEL, ENTITY_PLACEHOLDER, SCAM_TYPE_HINT, SCAM_TYPE_LABEL } from '../lib/format'
import type { EntityType, Report, ScamType } from '../lib/types'
import { normalizeAnyPhone } from '../lib/validation'
import { usePageTitle } from '../lib/usePageTitle'

const TYPES: EntityType[] = ['phone', 'upi', 'url']
const SCAM_TYPES = Object.keys(SCAM_TYPE_LABEL) as ScamType[]

interface Prefill { entity_type?: EntityType; entity_value?: string; message_text?: string; scam_type?: ScamType }
type Errors = Partial<Record<'entity_value' | 'scam_type' | 'description' | 'message_text', string>>

function validateEntity(type: EntityType, v: string): string | undefined {
  const s = v.trim()
  if (!s) return `Please type the ${ENTITY_LABEL[type].toLowerCase()}.`
  if (type === 'phone' && !normalizeAnyPhone(s)) return 'Please enter a phone number, like 98765 43210. For other countries, start with + (e.g. +1 912 642 9003).'
  if (type === 'upi' && !/^[\w.-]{2,256}@[a-zA-Z]{2,64}$/.test(s)) return 'Please enter a UPI ID, like name@okaxis.'
  if (type === 'url' && !/^(https?:\/\/)?[^\s/]+\.[^\s/]+/.test(s)) return 'Please enter a link, like example.com/page.'
}

export default function ReportPage() {
  usePageTitle('Report a scam')
  // From the Check page; a guest who signed in first gets the draft saved before the sign-in detour
  const locationState = useLocation().state as Prefill | null
  const [prefill] = useState<Prefill>(() => locationState ?? takeReportDraft<Prefill>() ?? {})
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()

  const [entityType, setEntityType] = useState<EntityType>(prefill.entity_type ?? 'phone')
  const [entityValue, setEntityValue] = useState(prefill.entity_value ?? '')
  const [scamType, setScamType] = useState<ScamType | ''>(prefill.scam_type && prefill.scam_type !== 'other' ? prefill.scam_type : '')
  const [description, setDescription] = useState('')
  const [messageText, setMessageText] = useState(prefill.message_text ?? '')
  const [errors, setErrors] = useState<Errors>({})

  const submitReport = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<Report>('/v1/reports', body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['my-reports'] })
      toast(`Thank you! Report #${r.id} sent. Our team will check it.`)
      navigate('/app/reports')
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 422) {
        setErrors({
          entity_value: err.fieldMessage('entity_value') ?? err.formMessages.find((m) => m.startsWith('entity_value'))?.replace('entity_value ', 'This '),
          scam_type: err.fieldMessage('scam_type'),
          description: err.fieldMessage('description'),
          message_text: err.fieldMessage('message_text'),
        })
      }
    },
  })
  const err = submitReport.error instanceof ApiError ? submitReport.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const next: Errors = {
      entity_value: validateEntity(entityType, entityValue),
      scam_type: scamType ? undefined : 'Please pick one option.',
      description: description.trim().length < 20
        ? `Please write a little more: at least 20 letters (${description.trim().length} so far).`
        : !/\p{L}/u.test(description) ? 'Please describe it in words.' : undefined,
      message_text: messageText.trim() && messageText.trim().length < 10 ? 'Paste the full message, or leave this empty.' : undefined,
    }
    setErrors(next)
    if (Object.values(next).some(Boolean)) return
    submitReport.mutate({
      entity_type: entityType,
      entity_value: entityValue.trim(),
      scam_type: scamType,
      description: description.trim(),
      message_text: messageText.trim() || null,
    })
  }

  return (
    <>
      <PageHeader
        title="Report a scam"
        description="Tell us about a scam you got. After our team confirms it, everyone who checks this number, UPI ID or link will see a warning."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <Card className="p-5 sm:p-7">
          <form onSubmit={submit} noValidate className="flex flex-col gap-7">
            <Step n={1} title="What did they contact you with?">
              <div role="radiogroup" aria-label="Type" className="mb-3 flex flex-wrap gap-2">
                {TYPES.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={entityType === t}
                    onClick={() => { setEntityType(t); setErrors((x) => ({ ...x, entity_value: undefined })) }}
                    className={clsx('h-9 rounded-full border px-4 text-sm font-medium transition-colors duration-150 cursor-pointer',
                      entityType === t ? 'border-brand bg-brand text-white' : 'border-line-strong text-ink-2 hover:bg-sunken hover:text-ink')}>
                    {ENTITY_LABEL[t]}
                  </button>
                ))}
              </div>
              <InputField label={ENTITY_LABEL[entityType]} value={entityValue} onChange={(e) => setEntityValue(e.target.value)}
                placeholder={ENTITY_PLACEHOLDER[entityType]} mono maxLength={500} autoComplete="off" autoCapitalize="none" spellCheck={false}
                inputMode={entityType === 'phone' ? 'tel' : entityType === 'url' ? 'url' : 'text'}
                onBlur={() => entityValue && setErrors((x) => ({ ...x, entity_value: validateEntity(entityType, entityValue) }))}
                error={errors.entity_value} />
            </Step>

            <Step n={2} title="What were they trying to do?">
              <fieldset aria-describedby={errors.scam_type ? 'scam-type-err' : undefined}>
                <legend className="sr-only">Scam type</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SCAM_TYPES.map((t) => (
                    <label key={t} className={clsx(
                      'flex cursor-pointer gap-3 rounded-md border p-3 transition-colors duration-150',
                      scamType === t ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong hover:bg-paper',
                    )}>
                      <input type="radio" name="scam_type" value={t} checked={scamType === t}
                        onChange={() => { setScamType(t); setErrors((x) => ({ ...x, scam_type: undefined })) }}
                        className="mt-1 size-4 shrink-0 accent-brand" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{SCAM_TYPE_LABEL[t]}</span>
                        <span className="mt-0.5 block text-xs text-ink-3">{SCAM_TYPE_HINT[t]}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {errors.scam_type && <p id="scam-type-err" role="alert" className="mt-2 text-sm text-danger">{errors.scam_type}</p>}
              </fieldset>
            </Step>

            <Step n={3} title="Tell us what happened">
              <div className="flex flex-col gap-5">
                <TextareaField label="What happened" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} showCount
                  rows={5} hint="When did it happen? What did they ask for? Did you lose money? Never write your own OTP, PIN or password here."
                  placeholder="Example: Someone called saying my bank KYC had expired and asked me for the OTP…" error={errors.description} />
                <TextareaField label="The message they sent" optional value={messageText} onChange={(e) => setMessageText(e.target.value)} maxLength={2000}
                  showCount rows={4} hint="Copy and paste the SMS or WhatsApp message. It helps us catch the same scam for others."
                  error={errors.message_text} />
              </div>
            </Step>

            {err && err.status === 409 && (
              <Alert tone="warning" title="You already reported this">
                Your earlier report is still being checked. You can see it in <Link to="/app/reports" className="font-medium underline">My reports</Link>.
              </Alert>
            )}
            {err && err.status !== 409 && err.status !== 422 && <Alert tone="danger" title="We couldn’t send your report">{err.message}</Alert>}

            <div className="flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-xs text-ink-3"><Lock className="size-3.5" aria-hidden /> Only our team sees your name. Others never see who reported.</p>
              <Button type="submit" loading={submitReport.isPending} icon={<Send className="size-4" />} className="w-full sm:w-auto">
                {submitReport.isPending ? 'Sending…' : 'Send report'}
              </Button>
            </div>
          </form>
        </Card>
        <aside className="flex flex-col gap-4 lg:sticky lg:top-8">
          {/* The desktop sidebar already shows the helpline */}
          <div className="lg:hidden"><HelplineNote /></div>
          <div className="rounded-md border border-line p-4 text-sm text-ink-2">
            <p className="font-semibold text-ink">What happens next?</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Our team checks your report.</li>
              <li>If it’s a scam, everyone who checks it gets a warning.</li>
              <li>You can see the status in <Link to="/app/reports" className="underline">My reports</Link>.</li>
            </ol>
          </div>
        </aside>
      </div>
    </>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-3 font-semibold text-ink">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-white" aria-hidden>{n}</span>
        {title}
      </h2>
      <div className="sm:pl-10">{children}</div>
    </section>
  )
}
