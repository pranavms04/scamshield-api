import { useMutation } from '@tanstack/react-query'
import { MailCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, InputField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { useSiteInfo } from '../lib/site'
import { usePageTitle } from '../lib/usePageTitle'
import { validateEmail } from '../lib/validation'

export default function ForgotPasswordPage() {
  usePageTitle('Forgot password')
  const site = useSiteInfo()
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string>()
  const [sentTo, setSentTo] = useState<string | null>(null)

  const send = useMutation({
    mutationFn: (addr: string) => api.post<{ detail: string }>('/v1/auth/forgot-password', { email: addr }, { auth: false }),
    onSuccess: (_, addr) => setSentTo(addr),
    onError: (err) => { if (err instanceof ApiError && err.status === 422) setError(err.fieldMessage('email') ?? 'Please check this email address.') },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const problem = validateEmail(email)
    setError(problem)
    if (!problem) send.mutate(email.trim())
  }

  const footer = <>Remembered it? <Link to="/login" className="font-medium text-brand underline underline-offset-2">Back to sign in</Link></>
  const minutes = site.data?.reset_link_minutes ?? 30
  const contact = site.data?.contact_email

  if (site.data && !site.data.password_reset_by_email) {
    return (
      <AuthLayout title="Forgot your password?" subtitle="We can’t send reset emails yet." footer={footer}>
        <Alert tone="info" title="Password reset by email isn’t set up on this site">
          {contact
            ? <>Write to <a className="font-medium text-brand underline" href={`mailto:${contact}`}>{contact}</a> from the email you signed up with, and we’ll help you get back in.</>
            : <>Please contact the team that runs this site to get back into your account.</>}
        </Alert>
      </AuthLayout>
    )
  }

  if (sentTo) {
    return (
      <AuthLayout title="Check your email" subtitle={<>If <strong className="font-medium text-ink break-all">{sentTo}</strong> has an account, a reset link is on its way.</>} footer={footer}>
        <div className="flex flex-col gap-5">
          <div className="flex gap-3 rounded-lg border border-line bg-surface p-4">
            <MailCheck className="mt-0.5 size-6 shrink-0 text-safe" aria-hidden />
            <ul className="flex flex-col gap-1.5 text-[15px] text-ink-2">
              <li>Open the email from ScamShield and tap <strong className="font-medium text-ink">Choose a new password</strong>.</li>
              <li>The link works once and expires in {minutes} minutes.</li>
              <li>No email after a few minutes? Check your spam or promotions folder.</li>
            </ul>
          </div>
          <Alert tone="warning" title="Stay safe">We will never call or message you asking for this link, your OTP or your password.</Alert>
          <Button variant="secondary" onClick={() => { setSentTo(null); send.reset() }}>Use a different email</Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Forgot your password?" subtitle="Enter the email you signed up with. We’ll send you a link to choose a new password." footer={footer}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {send.error instanceof ApiError && send.error.status === 429 && (
          <Alert tone="warning" title="Please wait a little">{send.error.message}</Alert>
        )}
        {send.error instanceof ApiError && ![422, 429].includes(send.error.status) && <Alert tone="danger">{send.error.message}</Alert>}
        <InputField label="Email" type="email" inputMode="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(undefined) }}
          error={error} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} autoFocus placeholder="you@example.com" />
        <Button type="submit" loading={send.isPending} className="w-full">{send.isPending ? 'Sending…' : 'Send reset link'}</Button>
        <p className="text-sm text-ink-3">Signed up with your mobile number only? Your account still has an email; use that one.</p>
      </form>
    </AuthLayout>
  )
}
