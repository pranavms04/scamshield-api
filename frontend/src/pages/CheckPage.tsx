import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { ClipboardPaste, Flag, MessageSquareText, RotateCcw, ShieldCheck } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { HelplineNote, TrustStrip } from '../components/brand'
import { Alert, Button, Card, InputField, PageHeader, TextareaField } from '../components/ui'
import { HelpfulPrompt } from '../components/feedback'
import { VerdictPanel } from '../components/Verdict'
import { ApiError, api } from '../lib/api'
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
  usePageTitle('Check a message')
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('message')
  const [message, setMessage] = useState('')
  const [phone, setPhone] = useState('')
  const [upi, setUpi] = useState('')
  const [url, setUrl] = useState('')
  const [clientError, setClientError] = useState<string | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  const check = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<CheckResponse>('/v1/check', body),
    onSuccess: () => {
      // On small screens the result is below the form; bring it into view
      if (window.matchMedia('(max-width: 1023px)').matches) {
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
      }
    },
  })
  const err = check.error instanceof ApiError ? check.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    setClientError(null)
    const body: Record<string, unknown> = { explain: true }
    if (mode === 'message') {
      if (message.trim().length < 2) return setClientError('Please paste the message first.')
      body.message = message.trim()
    } else {
      if (phone.trim()) body.phone = phone.trim()
      if (upi.trim()) body.upi_id = upi.trim()
      if (url.trim()) body.url = url.trim()
      if (Object.keys(body).length === 1) return setClientError('Please fill in at least one box.')
    }
    check.mutate(body)
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setMessage(text.slice(0, 2000))
    } catch {
      setClientError('We couldn’t paste for you. Long-press the box and tap Paste instead.')
    }
  }

  function reportThis() {
    const r = check.data
    if (!r) return
    const [type, values] = (Object.entries(r.detected_entities) as [EntityType, string[]][])[0] ?? []
    navigate('/app/report', {
      state: {
        entity_type: type, entity_value: values?.[0], message_text: mode === 'message' ? message.trim() : undefined,
        scam_type: r.explanation?.scam_type,
      },
    })
  }

  function reset() {
    check.reset()
    setMessage(''); setPhone(''); setUpi(''); setUrl('')
    setClientError(null)
  }

  return (
    <>
      <PageHeader
        title="Is it a scam? Check here"
        description="Paste a message you got, or type a phone number, UPI ID or link. We’ll tell you if it’s safe."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <Card className="p-5 sm:p-6 lg:sticky lg:top-8">
          <div role="tablist" aria-label="What do you want to check?" className="mb-5 grid grid-cols-2 rounded-md bg-sunken p-1">
            {(['message', 'details'] as const).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                onClick={() => { setMode(m); setClientError(null) }}
                className={clsx(
                  'h-9 rounded text-sm font-medium transition-colors duration-150 cursor-pointer',
                  mode === m ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink',
                )}
              >
                {m === 'message' ? 'Message' : 'Number, UPI or link'}
              </button>
            ))}
          </div>

          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {mode === 'message' ? (
              <>
                <TextareaField
                  label="Paste the message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
                  maxLength={2000}
                  showCount
                  rows={7}
                  placeholder="Long-press here and tap Paste, or type the message"
                  error={err?.fieldMessage('message') ?? (clientError && mode === 'message' ? clientError : undefined)}
                  autoFocus
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="secondary" size="sm" icon={<ClipboardPaste className="size-4" />} onClick={pasteFromClipboard}>
                    Paste
                  </Button>
                  <span className="text-sm text-ink-3">or try an example:</span>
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
              </>
            ) : (
              <>
                <p className="text-sm text-ink-2">Fill in one or more. We’ll see if other people reported it as a scam.</p>
                <InputField label="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} mono inputMode="tel"
                  placeholder="98765 43210 or +1 912 642 9003" autoComplete="off" error={err?.fieldMessage('phone')} />
                <InputField label="UPI ID" value={upi} onChange={(e) => setUpi(e.target.value)} mono placeholder="name@okaxis"
                  autoCapitalize="none" autoComplete="off" spellCheck={false} error={err?.fieldMessage('upi_id')} />
                <InputField label="Link" value={url} onChange={(e) => setUrl(e.target.value)} mono placeholder="bit.ly/abc123"
                  inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} error={err?.fieldMessage('url')} />
                {clientError && <Alert tone="warning">{clientError}</Alert>}
              </>
            )}

            {err && err.status !== 422 && (
              <Alert tone="danger" title={err.status === 429 ? 'Please wait a moment' : 'We couldn’t check this'}>
                {err.message}{err.retryAfter ? ` Try again in ${err.retryAfter}s.` : ''}
              </Alert>
            )}
            {err?.formMessages.map((m) => <Alert key={m} tone="warning">{m}</Alert>)}

            <div className="flex gap-2 pt-1">
              <Button type="submit" loading={check.isPending} icon={<ShieldCheck className="size-4" />} className="flex-1 sm:flex-none">
                {check.isPending ? 'Checking…' : 'Check now'}
              </Button>
              {(check.data || message || phone || upi || url) && (
                <Button type="button" variant="ghost" onClick={reset} icon={<RotateCcw className="size-4" />}>Clear</Button>
              )}
            </div>
          </form>
          <TrustStrip className="mt-5 border-t border-line pt-4 text-[13px]" />
        </Card>

        <div ref={resultRef} className="scroll-mt-20">
          {check.data ? (
            <div className="flex flex-col gap-4">
              <VerdictPanel result={check.data} />
              <HelpfulPrompt key={check.submittedAt} verdict={check.data.verdict} />
              {check.data.verdict !== 'likely_safe' && (
                <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-ink">Got this? Warn other people.</p>
                    <p className="text-sm text-ink-2">Report it. After our team confirms it, everyone who checks this number or link will see a warning.</p>
                  </div>
                  <Button variant="secondary" icon={<Flag className="size-4" />} onClick={reportThis} className="w-full sm:w-auto">Report it</Button>
                </Card>
              )}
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
  return (
    <div className={clsx('rounded-xl border border-dashed border-line-strong px-6 py-12 text-center', loading && 'animate-pulse')}>
      <MessageSquareText className="mx-auto size-8 text-ink-3" aria-hidden />
      <p className="mt-3 font-semibold text-ink">{loading ? 'Checking…' : 'Your answer will show here'}</p>
      <ul className="mx-auto mt-4 max-w-xs space-y-1.5 text-left text-sm text-ink-2">
        <li>· Is it safe, or a scam?</li>
        <li>· Why we think so</li>
        <li>· Did other people report it?</li>
        <li>· What you should do next</li>
      </ul>
    </div>
  )
}
