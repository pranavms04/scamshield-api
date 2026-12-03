import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { ClipboardPaste, MessageSquareText, RotateCcw, ShieldCheck } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { HelplineNote, TrustStrip } from '../components/brand'
import { RecentChecks } from '../components/RecentChecks'
import { ScreenshotButton } from '../components/ScreenshotButton'
import { ResultActions } from '../components/ResultActions'
import { SlowNotice } from '../components/SlowNotice'
import { Alert, Button, Card, InputField, PageHeader, TextareaField } from '../components/ui'
import { HelpfulPrompt } from '../components/feedback'
import { VerdictPanel } from '../components/Verdict'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { useScreenshotReader } from '../lib/ocr'
import { addRecent, saveReportDraft, type CheckInput, type RecentCheck } from '../lib/recent'
import type { CheckResponse, EntityType } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

const EXAMPLES = [
  { label: 'KYC expiry', text: 'Dear customer your SBI KYC has expired. Update immediately at http://bit.ly/sbi-kyc-upd or your account will be blocked today.' },
  { label: 'Part-time job', text: 'Hello! Earn Rs 3000 daily from home by liking YouTube videos. Part time task, contact HR on WhatsApp 9876543210.' },
  { label: 'Parcel fee', text: 'India Post: your parcel is held at the warehouse due to incomplete address. Pay Rs 49 redelivery fee at indiapost-track.top/pay' },
  { label: 'Normal message', text: 'Hi, are we still meeting for lunch tomorrow at 1? Let me know if you want to change the place.' },
]

type Mode = 'message' | 'details'

export default function CheckPage() {
  const { t } = useI18n()
  usePageTitle(t('nav.check'))
  const navigate = useNavigate()
  const { user } = useAuth()
  const [mode, setMode] = useState<Mode>('message')
  const [checkedInput, setCheckedInput] = useState<CheckInput>({})
  const [message, setMessage] = useState('')
  const [phone, setPhone] = useState('')
  const [upi, setUpi] = useState('')
  const [url, setUrl] = useState('')
  const [clientError, setClientError] = useState<string | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  const check = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<CheckResponse>('/v1/check', body),
    onSuccess: (result, body) => {
      const input: CheckInput = {}
      for (const k of ['message', 'phone', 'upi_id', 'url'] as const) if (typeof body[k] === 'string') input[k] = body[k] as string
      setCheckedInput(input)
      addRecent(input, result) // kept only in this browser
      // On small screens the result is below the form; bring it into view
      if (window.matchMedia('(max-width: 1023px)').matches) {
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
      }
    },
  })
  const err = check.error instanceof ApiError ? check.error : null
  const shot = useScreenshotReader((text) => { setMode('message'); setMessage(text); setClientError(null); check.reset() })

  function submit(e: FormEvent) {
    e.preventDefault()
    setClientError(null)
    const body: Record<string, unknown> = { explain: true }
    if (mode === 'message') {
      if (message.trim().length < 2) return setClientError(t('check.err_empty'))
      body.message = message.trim()
    } else {
      if (phone.trim()) body.phone = phone.trim()
      if (upi.trim()) body.upi_id = upi.trim()
      if (url.trim()) body.url = url.trim()
      if (Object.keys(body).length === 1) return setClientError(t('check.err_details'))
    }
    check.mutate(body)
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setMessage(text.slice(0, 2000))
    } catch {
      setClientError(t('check.err_paste'))
    }
  }

  function reportThis() {
    const r = check.data
    if (!r) return
    const [type, values] = (Object.entries(r.detected_entities) as [EntityType, string[]][])[0] ?? []
    const draft = { entity_type: type, entity_value: values?.[0], message_text: checkedInput.message, scam_type: r.explanation?.scam_type }
    if (!user) saveReportDraft(draft) // survives the sign-in detour; the report form picks it up afterwards
    navigate('/app/report', { state: draft })
  }

  function checkAgain(r: RecentCheck) {
    const i = r.input
    if (i.message) {
      setMode('message'); setMessage(i.message)
    } else {
      setMode('details'); setPhone(i.phone ?? ''); setUpi(i.upi_id ?? ''); setUrl(i.url ?? '')
    }
    setClientError(null)
    check.mutate({ explain: true, ...i })
  }

  function reset() {
    check.reset()
    setMessage(''); setPhone(''); setUpi(''); setUrl('')
    setClientError(null)
  }

  return (
    <>
      <PageHeader
        title={t('check.title')}
        description={t('check.desc')}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <div className="flex flex-col gap-4 lg:sticky lg:top-8">
        <Card className="p-5 sm:p-6">
          <div role="tablist" aria-label="What do you want to check?" className="mb-5 grid grid-cols-2 rounded-md bg-sunken p-1">
            {(['message', 'details'] as const).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                onClick={() => { setMode(m); setClientError(null) }}
                className={clsx(
                  'min-h-9 rounded px-2 py-1 text-sm leading-tight font-medium transition-colors duration-150 cursor-pointer',
                  mode === m ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink',
                )}
              >
                {t(m === 'message' ? 'check.tab_message' : 'check.tab_details')}
              </button>
            ))}
          </div>

          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {mode === 'message' ? (
              <>
                <TextareaField
                  label={t('check.message_label')}
                  value={message}
                  onChange={(e) => { setMessage(e.target.value); if (shot.state.kind === 'done') shot.reset() }}
                  onPaste={(e) => {
                    // A pasted screenshot: read its text instead of doing nothing
                    const img = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'))?.getAsFile()
                    if (img) { e.preventDefault(); void shot.read(img) }
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
                  maxLength={2000}
                  showCount
                  rows={7}
                  placeholder={t('check.message_placeholder')}
                  error={err?.fieldMessage('message') ?? (clientError && mode === 'message' ? clientError : undefined)}
                  autoFocus
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="secondary" size="sm" icon={<ClipboardPaste className="size-4" />} onClick={pasteFromClipboard}>
                    {t('check.paste')}
                  </Button>
                  <span className="text-sm text-ink-3">{t('check.try_example')}</span>
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => setMessage(ex.text)}
                      className="h-8 rounded-full border border-line px-3 text-xs text-ink-2 hover:border-line-strong hover:bg-sunken hover:text-ink cursor-pointer"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
                <ScreenshotButton reader={shot} />
              </>
            ) : (
              <>
                <p className="text-sm text-ink-2">{t('check.details_hint')}</p>
                <InputField label={t('check.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} mono inputMode="tel"
                  placeholder="98765 43210 or +1 912 642 9003" autoComplete="off" error={err?.fieldMessage('phone')} />
                <InputField label={t('check.upi')} value={upi} onChange={(e) => setUpi(e.target.value)} mono placeholder="name@okaxis"
                  autoCapitalize="none" autoComplete="off" spellCheck={false} error={err?.fieldMessage('upi_id')} />
                <InputField label={t('check.link')} value={url} onChange={(e) => setUrl(e.target.value)} mono placeholder="bit.ly/abc123"
                  inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} error={err?.fieldMessage('url')} />
                {clientError && <Alert tone="warning">{clientError}</Alert>}
              </>
            )}

            {err && err.status !== 422 && (
              <Alert tone="danger" title={t(err.status === 429 ? 'check.wait' : 'check.couldnt_check')}>
                {err.status === 429 ? t('check.rate_limited') : err.message}
                {err.retryAfter ? ` ${t('check.try_in', { s: err.retryAfter })}` : ''}
                {err.status === 429 && !user && <> <Link to="/login" className="font-medium text-brand underline underline-offset-2">{t('check.or_sign_in')}</Link></>}
              </Alert>
            )}
            {err?.formMessages.map((m) => <Alert key={m} tone="warning">{m}</Alert>)}

            <div className="flex gap-2 pt-1">
              <Button type="submit" loading={check.isPending} icon={<ShieldCheck className="size-4" />} className="flex-1 sm:flex-none">
                {t(check.isPending ? 'check.checking' : 'check.check_now')}
              </Button>
              {(check.data || message || phone || upi || url) && (
                <Button type="button" variant="ghost" onClick={reset} icon={<RotateCcw className="size-4" />}>{t('check.clear')}</Button>
              )}
            </div>
            <SlowNotice pending={check.isPending} />
          </form>
          <TrustStrip className="mt-5 border-t border-line pt-4 text-[13px]" />
        </Card>
        <RecentChecks onPick={checkAgain} />
        </div>

        <div ref={resultRef} className="scroll-mt-20">
          {check.data ? (
            <div className="flex flex-col gap-4">
              <VerdictPanel result={check.data}
                actions={<ResultActions result={check.data} input={checkedInput} onReport={reportThis} />} />
              {!user && check.data.verdict !== 'likely_safe' && (
                <p className="px-1 text-sm text-ink-2">
                  {t('check.report_needs_account')}{' '}
                  <Link to="/register" className="font-medium text-brand underline underline-offset-2">{t('check.create_account_link')}</Link>.
                </p>
              )}
              <HelpfulPrompt key={check.submittedAt} verdict={check.data.verdict} />
              {check.data.verdict === 'high_risk' && <HelplineNote />}
            </div>
          ) : (
            <ResultPlaceholder loading={check.isPending} />
          )}
        </div>
      </div>
    </>
  )
}

function ResultPlaceholder({ loading }: { loading: boolean }) {
  const { t } = useI18n()
  return (
    <div className={clsx('rounded-xl border border-dashed border-line-strong px-6 py-12 text-center', loading && 'animate-pulse')}>
      <MessageSquareText className="mx-auto size-8 text-ink-3" aria-hidden />
      <p className="mt-3 font-semibold text-ink">{t(loading ? 'check.checking' : 'check.answer_here')}</p>
      <ul className="mx-auto mt-4 max-w-xs space-y-1.5 text-left text-sm text-ink-2">
        <li>· {t('check.point_safe')}</li>
        <li>· {t('check.point_why')}</li>
        <li>· {t('check.point_reported')}</li>
        <li>· {t('check.point_next')}</li>
      </ul>
    </div>
  )
}
