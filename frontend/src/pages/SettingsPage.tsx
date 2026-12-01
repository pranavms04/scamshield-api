import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOut, MessageSquareHeart } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { HelplineNote } from '../components/brand'
import { useFeedback } from '../components/feedback'
import { PasswordChecklist } from '../components/PasswordChecklist'
import { useToast } from '../components/toast'
import { Alert, Button, Card, InputField, PageHeader, PasswordField, SelectField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { INDIAN_STATES, formatDate, prettyPhone } from '../lib/format'
import type { User } from '../lib/types'
import { normalizePhone, passwordOk, passwordRules, validateCity, validateName, validatePhone } from '../lib/validation'
import { usePageTitle } from '../lib/usePageTitle'

export default function SettingsPage() {
  usePageTitle('Your account')
  const { user, signOut } = useAuth()
  const feedback = useFeedback()
  if (!user) return null
  return (
    <>
      <PageHeader title="Your account" description="Change your details or password." />
      <div className="flex flex-col gap-6">
        <ProfileForm user={user} />
        <PasswordForm user={user} />
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold text-ink">Account</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div><dt className="text-ink-3">Email</dt><dd className="mt-0.5 break-all text-ink">{user.email}</dd></div>
            <div><dt className="text-ink-3">Member since</dt><dd className="mt-0.5 text-ink">{formatDate(user.created_at)}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-ink-3">Email can’t be changed, since it identifies your reports.</p>
          <div className="mt-5 border-t border-line pt-5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" icon={<MessageSquareHeart className="size-4" />} onClick={feedback.open}>Send feedback</Button>
              <Button variant="secondary" icon={<LogOut className="size-4" />} onClick={signOut}>Sign out</Button>
            </div>
          </div>
        </Card>
        <div className="lg:hidden"><HelplineNote /></div>
      </div>
    </>
  )
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className="grid gap-6 p-5 sm:p-6 md:grid-cols-[240px_1fr]">
      <div>
        <h2 className="font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
      </div>
      <div className="max-w-lg">{children}</div>
    </Card>
  )
}

function ProfileForm({ user }: { user: User }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({
    full_name: user.full_name ?? '', phone: user.phone ? prettyPhone(user.phone) : '', state: user.state ?? '', city: user.city ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({})

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<User>('/v1/auth/me', body),
    onSuccess: (u) => {
      qc.setQueriesData({ queryKey: ['me'] }, u)
      toast('Your details are saved')
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) return
      if (err.status === 409) setErrors({ phone: 'This mobile number is already used by another account.' })
      if (err.status === 422) setErrors({
        full_name: err.fieldMessage('full_name'), phone: err.fieldMessage('phone'), state: err.fieldMessage('state'), city: err.fieldMessage('city'),
      })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = {
      full_name: validateName(f.full_name),
      phone: validatePhone(f.phone),
      state: f.state ? undefined : 'Choose your state or union territory.',
      city: validateCity(f.city),
    }
    setErrors(next)
    if (Object.values(next).some(Boolean)) return
    // Send only what changed
    const body: Record<string, unknown> = {}
    const name = f.full_name.trim().replace(/\s+/g, ' ')
    if (name !== (user.full_name ?? '')) body.full_name = name
    if (normalizePhone(f.phone) !== user.phone) body.phone = f.phone.trim()
    if (f.state !== (user.state ?? '')) body.state = f.state
    if (f.city.trim() !== (user.city ?? '')) body.city = f.city.trim() || null
    if (!Object.keys(body).length) return toast('Nothing changed')
    save.mutate(body)
  }

  return (
    <Section title="Your details" description="We use your state to send reports to the right cyber police team.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <InputField label="Full name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} error={errors.full_name}
          autoComplete="name" maxLength={100} />
        <InputField label="Mobile number" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })}
          error={errors.phone} autoComplete="tel-national" maxLength={20} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="State / UT" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} error={errors.state}>
            <option value="" disabled>Select…</option>
            {INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
          </SelectField>
          <InputField label="City" optional value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} error={errors.city} maxLength={60} />
        </div>
        {save.error instanceof ApiError && ![409, 422].includes(save.error.status) && <Alert tone="danger">{save.error.message}</Alert>}
        <div><Button type="submit" loading={save.isPending} className="w-full sm:w-auto">Save changes</Button></div>
      </form>
    </Section>
  )
}

function PasswordForm({ user }: { user: User }) {
  const toast = useToast()
  const empty = { current_password: '', new_password: '', confirm_new_password: '' }
  const [f, setF] = useState(empty)
  const [errors, setErrors] = useState<Partial<Record<keyof typeof empty, string>>>({})
  const ctx = { email: user.email, name: user.full_name ?? undefined, phone: user.phone ?? undefined }

  const change = useMutation({
    mutationFn: () => api.post('/v1/auth/change-password', f),
    onSuccess: () => { setF(empty); setErrors({}); toast('Your password is changed') },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 422) {
        setErrors({
          current_password: err.fieldMessage('current_password'),
          new_password: err.fieldMessage('new_password') ?? err.formMessages[0],
          confirm_new_password: err.fieldMessage('confirm_new_password'),
        })
      }
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = {
      current_password: f.current_password ? undefined : 'Enter your current password.',
      new_password: !f.new_password ? 'Create a new password.'
        : !passwordOk(f.new_password, ctx) ? 'Your new password doesn’t meet all the requirements.'
        : f.new_password === f.current_password ? 'Choose a password different from your current one.' : undefined,
      confirm_new_password: f.confirm_new_password !== f.new_password ? 'Passwords don’t match.' : undefined,
    }
    setErrors(next)
    if (!Object.values(next).some(Boolean)) change.mutate()
  }

  return (
    <Section title="Password" description="Use a password you don’t use on any other website.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <input type="text" autoComplete="username" value={user.email} readOnly hidden />
        <PasswordField label="Current password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })}
          error={errors.current_password} autoComplete="current-password" maxLength={64} />
        <div className="flex flex-col gap-2">
          <PasswordField label="New password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })}
            error={errors.new_password} autoComplete="new-password" maxLength={64} />
          {f.new_password && <PasswordChecklist rules={passwordRules(f.new_password, ctx)} />}
        </div>
        <PasswordField label="Confirm new password" value={f.confirm_new_password} onChange={(e) => setF({ ...f, confirm_new_password: e.target.value })}
          error={errors.confirm_new_password} autoComplete="new-password" maxLength={64} />
        {change.error instanceof ApiError && change.error.status !== 422 && <Alert tone="danger">{change.error.message}</Alert>}
        <div><Button type="submit" loading={change.isPending} className="w-full sm:w-auto">Change password</Button></div>
      </form>
    </Section>
  )
}
