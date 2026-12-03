import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/AuthLayout'
import { SlowNotice } from '../components/SlowNotice'
import { Alert, Button, InputField, PasswordField } from '../components/ui'
import { ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { usePageTitle } from '../lib/usePageTitle'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_RE = /^(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}$/

export default function LoginPage() {
  usePageTitle('Sign in')
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string; registered?: string } | null)?.from ?? '/app'
  const justRegistered = (location.state as { registered?: string } | null)?.registered
  const passwordReset = (location.state as { passwordReset?: boolean } | null)?.passwordReset

  const [username, setUsername] = useState(justRegistered ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({})
  const [formError, setFormError] = useState<{ title: string; body: ReactNode; tone: 'danger' | 'warning' } | null>(null)
  const [busy, setBusy] = useState(false)

  function validate() {
    const e: typeof errors = {}
    const u = username.trim()
    if (!u) e.username = 'Please enter your email or mobile number.'
    else if (u.includes('@') ? !EMAIL_RE.test(u) : !PHONE_RE.test(u)) e.username = 'Please check this. Use an email like name@gmail.com or a 10-digit mobile number.'
    if (!password) e.password = 'Please enter your password.'
    else if (password.length > 64) e.password = 'Passwords are at most 64 characters.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setFormError(null)
    if (!validate()) return
    setBusy(true)
    try {
      await signIn(username.trim(), password, remember)
      navigate(from, { replace: true })
    } catch (err) {
      if (!(err instanceof ApiError)) throw err
      if (err.status === 422) {
        setErrors({ username: err.fieldMessage('username'), password: err.fieldMessage('password') })
      } else if (err.status === 429) {
        const mins = err.retryAfter ? Math.ceil(err.retryAfter / 60) : 15
        setFormError({ tone: 'warning', title: 'Too many tries', body: <>To keep your account safe, please wait about {mins} minute{mins > 1 ? 's' : ''} and try again. Forgot your password? <Link to="/forgot-password" className="font-medium text-brand underline underline-offset-2">Reset it now</Link>.</> })
      } else if (err.status === 401) {
        setFormError({ tone: 'danger', title: 'Wrong details', body: <>The email, mobile number or password is not correct. Please try again, or <Link to="/forgot-password" className="font-medium text-brand underline underline-offset-2">reset your password</Link>.</> })
        setPassword('')
      } else if (err.status === 403) {
        setFormError({ tone: 'danger', title: 'Account blocked', body: 'This account has been blocked. Contact us if you think this is a mistake.' })
      } else {
        setFormError({ tone: 'danger', title: 'We couldn’t sign you in', body: err.message })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Use your email or mobile number."
      footer={<>New here? <Link to="/register" className="font-medium text-brand underline underline-offset-2">Create a free account</Link></>}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {justRegistered && !formError && <Alert tone="success" title="Your account is ready">Sign in to start checking messages.</Alert>}
        {passwordReset && !formError && <Alert tone="success" title="Your password is changed">Sign in with your new password.</Alert>}
        {formError && <Alert tone={formError.tone} title={formError.title}>{formError.body}</Alert>}
        <InputField
          label="Email or mobile number"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          error={errors.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          autoFocus={!justRegistered}
          placeholder="you@example.com or 98765 43210"
        />
        <PasswordField
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          autoComplete="current-password"
          maxLength={64}
          autoFocus={!!justRegistered}
        />
        <div className="-mt-1 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-2">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
              className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-brand" aria-describedby="remember-hint" />
            <span>
              Keep me signed in on this device
              <span id="remember-hint" className="block text-xs text-ink-3">Untick on a shared or public computer.</span>
            </span>
          </label>
          <Link to="/forgot-password" className="text-sm font-medium text-brand underline-offset-2 hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" loading={busy} className="mt-1 w-full">{busy ? 'Signing in…' : 'Sign in'}</Button>
        <SlowNotice pending={busy} />
      </form>
    </AuthLayout>
  )
}
