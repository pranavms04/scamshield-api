import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordChecklist } from '../components/PasswordChecklist'
import { Alert, Button, InputField, PasswordField, SelectField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { INDIAN_STATES } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'
import {
  passwordOk, passwordRules, validateCity, validateEmail, validateName, validatePhone,
} from '../lib/validation'

type Fields = 'full_name' | 'email' | 'phone' | 'password' | 'confirm_password' | 'state' | 'city' | 'accept_terms'
type Errors = Partial<Record<Fields, string>>

const initial = { full_name: '', email: '', phone: '', password: '', confirm_password: '', state: '', city: '', accept_terms: false }

export default function RegisterPage() {
  usePageTitle('Create an account')
  const navigate = useNavigate()
  const [f, setF] = useState(initial)
  const [errors, setErrors] = useState<Errors>({})
  const [touched, setTouched] = useState<Partial<Record<Fields, boolean>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rules = passwordRules(f.password, { email: f.email, name: f.full_name, phone: f.phone })

  function check(name: Fields, values = f): string | undefined {
    switch (name) {
      case 'full_name': return validateName(values.full_name)
      case 'email': return validateEmail(values.email)
      case 'phone': return validatePhone(values.phone)
      case 'password':
        if (!values.password) return 'Please create a password.'
        return passwordOk(values.password, { email: values.email, name: values.full_name, phone: values.phone })
          ? undefined : 'Your password needs everything in the list below.'
      case 'confirm_password':
        if (!values.confirm_password) return 'Please type your password again.'
        return values.confirm_password !== values.password ? 'The two passwords are not the same.' : undefined
      case 'state': return values.state ? undefined : 'Please choose your state.'
      case 'city': return validateCity(values.city)
      case 'accept_terms': return values.accept_terms ? undefined : 'Please tick this box to continue.'
    }
  }

  function set<K extends keyof typeof initial>(name: K, value: (typeof initial)[K]) {
    const next = { ...f, [name]: value }
    setF(next)
    // Re-validate as they type only once a field has been left (no shouting at the first keystroke)
    if (touched[name as Fields] || errors[name as Fields]) setErrors((e) => ({ ...e, [name]: check(name as Fields, next) }))
    if (name === 'password' && (touched.confirm_password || errors.confirm_password) && next.confirm_password) {
      setErrors((e) => ({ ...e, confirm_password: check('confirm_password', next) }))
    }
  }

  const blur = (name: Fields) => () => {
    setTouched((t) => ({ ...t, [name]: true }))
    setErrors((e) => ({ ...e, [name]: check(name) }))
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setFormError(null)
    const all: Errors = {}
    ;(Object.keys(initial) as Fields[]).forEach((k) => { const m = check(k); if (m) all[k] = m })
    setErrors(all)
    if (Object.keys(all).length) {
      const first = (Object.keys(initial) as Fields[]).find((k) => all[k])
      document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] select`)?.focus()
      return
    }
    setBusy(true)
    try {
      await api.post('/v1/auth/register', {
        full_name: f.full_name.trim().replace(/\s+/g, ' '),
        email: f.email.trim(),
        phone: f.phone.trim(),
        password: f.password,
        confirm_password: f.confirm_password,
        state: f.state,
        city: f.city.trim() || null,
        accept_terms: f.accept_terms,
      }, { auth: false })
      navigate('/login', { state: { registered: f.email.trim().toLowerCase() } })
    } catch (err) {
      if (!(err instanceof ApiError)) throw err
      if (err.status === 422) {
        const mapped: Errors = {}
        for (const k of Object.keys(initial) as Fields[]) { const m = err.fieldMessage(k); if (m) mapped[k] = m }
        setErrors(mapped)
        setFormError(err.formMessages[0] ?? (Object.keys(mapped).length ? null : err.message))
      } else if (err.status === 409) {
        if (/phone/i.test(err.message)) setErrors((e) => ({ ...e, phone: 'This number already has an account. Try signing in.' }))
        else setErrors((e) => ({ ...e, email: 'This email already has an account. Try signing in.' }))
        setFormError(null)
      } else {
        setFormError(err.message)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Create a free account"
      subtitle="It takes about a minute. We never ask for your bank details, OTP or PIN."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-brand underline underline-offset-2">Sign in</Link></>}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {formError && <Alert tone="danger" title="We couldn’t create your account">{formError}</Alert>}

        <fieldset className="flex flex-col gap-5">
          <legend className="mb-4 font-semibold text-ink">About you</legend>
          <div data-field="full_name">
            <InputField label="Full name" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} onBlur={blur('full_name')}
              error={errors.full_name} autoComplete="name" maxLength={100} placeholder="Priya Sharma" />
          </div>
          <div data-field="email">
            <InputField label="Email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} onBlur={blur('email')}
              error={errors.email} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="you@example.com" />
          </div>
          <div data-field="phone">
            <InputField label="Mobile number" type="tel" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)}
              onBlur={blur('phone')} error={errors.phone} autoComplete="tel-national" maxLength={20} placeholder="98765 43210"
              hint="You can also sign in with this number." />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div data-field="state">
              <SelectField label="State" value={f.state} onChange={(e) => { set('state', e.target.value); setErrors((x) => ({ ...x, state: undefined })) }}
                onBlur={blur('state')} error={errors.state} autoComplete="address-level1">
                <option value="" disabled>Select…</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </SelectField>
            </div>
            <div data-field="city">
              <InputField label="City" optional value={f.city} onChange={(e) => set('city', e.target.value)} onBlur={blur('city')}
                error={errors.city} autoComplete="address-level2" maxLength={60} placeholder="Kochi" />
            </div>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-5 border-t border-line pt-6">
          <legend className="mb-4 font-semibold text-ink">Choose a password</legend>
          <div data-field="password" className="flex flex-col gap-2">
            <PasswordField label="Password" value={f.password} onChange={(e) => set('password', e.target.value)} onBlur={blur('password')}
              error={errors.password} autoComplete="new-password" maxLength={64} />
            <PasswordChecklist rules={rules} />
          </div>
          <div data-field="confirm_password">
            <PasswordField label="Type password again" value={f.confirm_password} onChange={(e) => set('confirm_password', e.target.value)}
              onBlur={blur('confirm_password')} error={errors.confirm_password} autoComplete="new-password" maxLength={64} />
          </div>
        </fieldset>

        <div data-field="accept_terms">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={f.accept_terms}
              onChange={(e) => { set('accept_terms', e.target.checked); setErrors((x) => ({ ...x, accept_terms: undefined })) }}
              className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-brand"
              aria-invalid={!!errors.accept_terms || undefined}
              aria-describedby={errors.accept_terms ? 'terms-err' : undefined}
            />
            <span>
              I am 18 or older and agree to the{' '}
              <Link to="/terms" target="_blank" className="font-medium text-brand underline underline-offset-2">Terms</Link> and{' '}
              <Link to="/privacy" target="_blank" className="font-medium text-brand underline underline-offset-2">Privacy policy</Link>.
              I will only report real scams.
            </span>
          </label>
          {errors.accept_terms && <p id="terms-err" role="alert" className="mt-1.5 pl-[30px] text-sm text-danger">{errors.accept_terms}</p>}
        </div>

        <Button type="submit" loading={busy} className="w-full">{busy ? 'Creating account…' : 'Create account'}</Button>
      </form>
    </AuthLayout>
  )
}
