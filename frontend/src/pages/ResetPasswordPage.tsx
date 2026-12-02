import { useMutation } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordChecklist } from '../components/PasswordChecklist'
import { Alert, Button, ButtonLink, PasswordField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { clearSession, forgetDevice } from '../lib/session'
import { usePageTitle } from '../lib/usePageTitle'
import { passwordOk, passwordRules } from '../lib/validation'

const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/

export default function ResetPasswordPage() {
  usePageTitle('Choose a new password')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Read the token once, then remove it from the address bar so it isn't left in history or shared by accident
  const [token] = useState(() => params.get('token') ?? '')
  useEffect(() => {
    if (params.has('token')) window.history.replaceState(null, '', '/reset-password')
  }, [params])

  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ pw?: string; confirm?: string }>({})

  const reset = useMutation({
    mutationFn: () => api.post('/v1/auth/reset-password', { token, new_password: pw, confirm_new_password: confirm }, { auth: false }),
    onSuccess: () => {
      clearSession() // every session was signed out; start clean
      forgetDevice()
      navigate('/login', { replace: true, state: { passwordReset: true } })
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 422) {
        setErrors({ pw: err.fieldMessage('new_password') ?? err.formMessages[0], confirm: err.fieldMessage('confirm_new_password') })
      }
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = {
      pw: !pw ? 'Create a new password.' : !passwordOk(pw) ? 'Your password doesn’t meet all the requirements yet.' : undefined,
      confirm: confirm !== pw ? 'Passwords don’t match.' : undefined,
    }
    setErrors(next)
    if (!next.pw && !next.confirm) reset.mutate()
  }

  const footer = <>Remembered it? <Link to="/login" className="font-medium text-brand underline underline-offset-2">Back to sign in</Link></>
  const linkProblem = !TOKEN_RE.test(token) || (reset.error instanceof ApiError && reset.error.status === 400)

  if (linkProblem) {
    return (
      <AuthLayout title="This link doesn’t work" subtitle="Reset links work once and expire after a short time." footer={footer}>
        <div className="flex flex-col gap-5">
          <Alert tone="warning" title="Ask for a new link">
            The link may be old, already used, or copied incompletely from the email. Request a new one; it only takes a moment.
          </Alert>
          <ButtonLink to="/forgot-password" className="w-full">Send me a new link</ButtonLink>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Choose a new password" subtitle="After this, you’ll be signed out on every device and can sign in with the new password." footer={footer}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {reset.error instanceof ApiError && ![400, 422].includes(reset.error.status) && <Alert tone="danger">{reset.error.message}</Alert>}
        <div className="flex flex-col gap-2">
          <PasswordField label="New password" value={pw} onChange={(e) => { setPw(e.target.value); setErrors({}) }} error={errors.pw}
            autoComplete="new-password" maxLength={64} autoFocus />
          {pw && <PasswordChecklist rules={passwordRules(pw)} />}
        </div>
        <PasswordField label="Type it again" value={confirm} onChange={(e) => { setConfirm(e.target.value); setErrors((x) => ({ ...x, confirm: undefined })) }}
          error={errors.confirm} autoComplete="new-password" maxLength={64} />
        <Button type="submit" loading={reset.isPending} className="w-full">{reset.isPending ? 'Saving…' : 'Save new password'}</Button>
      </form>
    </AuthLayout>
  )
}
