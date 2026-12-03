import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { Annoyed, CheckCircle2, Frown, Laugh, Meh, Smile, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode,
} from 'react'
import { useLocation } from 'react-router-dom'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import type { Verdict } from '../lib/types'
import { EMAIL_RE } from '../lib/validation'
import { Alert, Button, InputField, TextareaField } from './ui'

/* ------------------------------------------------------------------
   Feedback: one dialog the whole app can open (useFeedback().open()),
   plus a small "Was this helpful?" prompt shown under check results.
   ------------------------------------------------------------------ */

type Category = 'general' | 'bug' | 'idea'

const RATINGS = [
  { value: 1, label: 'Very bad', icon: Frown },
  { value: 2, label: 'Bad', icon: Annoyed },
  { value: 3, label: 'Okay', icon: Meh },
  { value: 4, label: 'Good', icon: Smile },
  { value: 5, label: 'Very good', icon: Laugh },
]

const CATEGORIES: { value: Category; label: string; prompt: string; placeholder: string }[] = [
  { value: 'general', label: 'General', prompt: 'Anything you’d like to tell us?', placeholder: 'What did you like? What was hard?' },
  { value: 'bug', label: 'Something’s broken', prompt: 'What went wrong?', placeholder: 'What were you doing, and what happened?' },
  { value: 'idea', label: 'Idea', prompt: 'What should we add or change?', placeholder: 'It would help me if ScamShield could…' },
]

interface FeedbackBody {
  category: Category | 'result'
  rating?: number
  helpful?: boolean
  verdict?: Verdict
  message?: string
  page?: string
  contact_email?: string
}

function cleanPath(pathname: string) {
  return pathname.replace(/[^\w\-./?=&%]/g, '').slice(0, 200) || '/'
}

export function useSendFeedback() {
  return useMutation({ mutationFn: (body: FeedbackBody) => api.post('/v1/feedback', body as unknown as Record<string, unknown>) })
}

const FeedbackContext = createContext<{ open: () => void }>({ open: () => {} })
export const useFeedback = () => useContext(FeedbackContext)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false)
  const open = useCallback(() => setOpen(true), [])
  return (
    <FeedbackContext.Provider value={{ open }}>
      {children}
      {isOpen && <FeedbackDialog onClose={() => setOpen(false)} />}
    </FeedbackContext.Provider>
  )
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { user } = useAuth()
  const { pathname } = useLocation()
  const send = useSendFeedback()

  const [category, setCategory] = useState<Category>('general')
  const [rating, setRating] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<{ form?: string; message?: string; email?: string }>({})

  // Native <dialog>: focus trap, Esc to close and an accessible backdrop for free
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    const onCancel = (e: Event) => { e.preventDefault(); onClose() }
    d?.addEventListener('cancel', onCancel)
    return () => d?.removeEventListener('cancel', onCancel)
  }, [onClose])

  const cat = CATEGORIES.find((c) => c.value === category)!

  function submit(e: FormEvent) {
    e.preventDefault()
    const msg = message.trim()
    const next: typeof errors = {}
    if (category === 'general' && rating === null && !msg) next.form = 'Choose how it was, or write a few words.'
    if (category !== 'general' && msg.length < 10) next.message = 'Please write at least 10 characters so we understand.'
    if (msg && msg.length < 3) next.message = 'Please write a little more.'
    if (!user && email.trim() && !EMAIL_RE.test(email.trim())) next.email = 'Please check your email address.'
    setErrors(next)
    if (Object.keys(next).length) return
    send.mutate({
      category,
      rating: category === 'general' && rating !== null ? rating : undefined,
      message: msg || undefined,
      page: cleanPath(pathname),
      contact_email: !user && email.trim() ? email.trim() : undefined,
    }, {
      onError: (err) => {
        if (err instanceof ApiError && err.status === 422) {
          setErrors({ message: err.fieldMessage('message'), email: err.fieldMessage('contact_email'), form: err.formMessages[0] })
        }
      },
    })
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="feedback-title"
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className={clsx(
        'm-0 mt-auto w-full max-w-none rounded-t-2xl bg-surface p-0 text-ink shadow-pop backdrop:bg-ink/40',
        'sm:m-auto sm:max-w-lg sm:rounded-2xl',
        'max-h-[92dvh] overflow-y-auto',
      )}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4 sm:px-6">
        <h2 id="feedback-title" className="text-lg font-semibold">Send feedback</h2>
        <button onClick={onClose} className="flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-sunken cursor-pointer" aria-label="Close">
          <X className="size-5" />
        </button>
      </div>

      {send.isSuccess ? (
        <div className="flex flex-col items-center px-6 py-10 text-center" role="status">
          <span className="flex size-12 items-center justify-center rounded-full bg-safe-soft text-safe"><CheckCircle2 className="size-6" aria-hidden /></span>
          <p className="mt-4 text-lg font-semibold">Thank you!</p>
          <p className="mt-1 max-w-xs text-ink-2">We read every message. Your feedback helps us make ScamShield better for everyone.</p>
          <Button className="mt-6 w-full sm:w-auto" onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5 px-5 py-5 sm:px-6">
          <div role="radiogroup" aria-label="Type of feedback" className="grid grid-cols-3 gap-1 rounded-lg bg-sunken p-1">
            {CATEGORIES.map((c) => (
              <button key={c.value} type="button" role="radio" aria-checked={category === c.value}
                onClick={() => { setCategory(c.value); setErrors({}) }}
                className={clsx('min-h-10 rounded-md px-2 text-[13px] font-medium leading-tight transition-colors cursor-pointer sm:text-sm',
                  category === c.value ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink')}>
                {c.label}
              </button>
            ))}
          </div>

          {category === 'general' && (
            <fieldset>
              <legend className="text-[15px] font-medium">How was your experience?</legend>
              <div className="mt-2 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Rating">
                {RATINGS.map(({ value, label, icon: Icon }) => (
                  <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={label}
                    onClick={() => { setRating(value); setErrors((x) => ({ ...x, form: undefined })) }}
                    className={clsx('flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer sm:text-xs',
                      rating === value ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line text-ink-2 hover:border-line-strong hover:bg-paper')}>
                    <Icon className="size-6" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <TextareaField label={cat.prompt} optional={category === 'general'} value={message} onChange={(e) => setMessage(e.target.value)}
            maxLength={1000} showCount rows={4} placeholder={cat.placeholder} error={errors.message}
            hint="Please don’t include passwords, OTPs or bank details." />

          {!user && (
            <InputField label="Your email" optional type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254}
              autoComplete="email" placeholder="you@example.com" error={errors.email} hint="Only if you’d like us to reply." />
          )}

          {errors.form && <Alert tone="warning">{errors.form}</Alert>}
          {send.error instanceof ApiError && send.error.status !== 422 && (
            <Alert tone="danger" title={send.error.status === 429 ? 'Please wait a minute' : 'We couldn’t send this'}>
              {send.error.status === 429 ? 'You’ve sent a lot of feedback just now. Try again in a minute.' : send.error.message}
            </Alert>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={send.isPending}>{send.isPending ? 'Sending…' : 'Send feedback'}</Button>
          </div>
        </form>
      )}
    </dialog>
  )
}

/** Shown under a check result: one tap to say if it helped, optional note if not. */
export function HelpfulPrompt({ verdict }: { verdict: Verdict }) {
  const { t } = useI18n()
  const send = useSendFeedback()
  const { pathname } = useLocation()
  const [answer, setAnswer] = useState<boolean | null>(null)
  const [note, setNote] = useState('')

  function sendAnswer(helpful: boolean, message?: string) {
    send.mutate({ category: 'result', helpful, verdict, message, page: cleanPath(pathname) })
  }

  if (send.isSuccess) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-line bg-surface px-5 py-4 text-sm text-ink-2" role="status">
        <CheckCircle2 className="size-4 text-safe" aria-hidden /> Thanks for telling us. It helps us get better.
      </p>
    )
  }

  return (
    <div className="rounded-xl border border-line bg-surface px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium text-ink">{t('helpful.q')}</p>
        <div className="flex gap-2">
          <Button size="sm" variant={answer === true ? 'primary' : 'secondary'} icon={<ThumbsUp className="size-4" />}
            loading={send.isPending && answer === true} onClick={() => { setAnswer(true); sendAnswer(true) }}>{t('helpful.yes')}</Button>
          <Button size="sm" variant={answer === false ? 'primary' : 'secondary'} icon={<ThumbsDown className="size-4" />}
            onClick={() => setAnswer(false)}>{t('helpful.no')}</Button>
        </div>
      </div>
      {answer === false && (
        <form className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start" onSubmit={(e) => { e.preventDefault(); sendAnswer(false, note.trim().length >= 3 ? note.trim() : undefined) }}>
          <label htmlFor="helpful-note" className="sr-only">What was wrong?</label>
          <input id="helpful-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoFocus
            placeholder="What was wrong? (optional)"
            className="h-11 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-base focus:border-brand focus:ring-3 focus:ring-brand/15 focus:outline-none" />
          <Button type="submit" size="sm" className="h-11" loading={send.isPending}>Send</Button>
        </form>
      )}
      {send.isError && <p className="mt-2 text-sm text-danger" role="alert">We couldn’t send that. Please try again.</p>}
    </div>
  )
}
