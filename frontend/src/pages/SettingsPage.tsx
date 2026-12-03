import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, LogOut, MessageSquareHeart, MonitorSmartphone, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { HelplineNote } from '../components/brand'
import { useFeedback } from '../components/feedback'
import { SiteLinks } from '../components/InfoLayout'
import { PasswordChecklist } from '../components/PasswordChecklist'
import { useToast } from '../components/toast'
import { Alert, Button, Card, InputField, PageHeader, PasswordField, SelectField } from '../components/ui'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { INDIAN_STATES, formatDate, prettyPhone } from '../lib/format'
import type { Token, User } from '../lib/types'
import { normalizePhone, passwordOk, passwordRules, validateCity, validateName, validatePhone } from '../lib/validation'
import { clearRecent } from '../lib/recent'
import { clearSession, forgetDevice } from '../lib/session'
import { usePageTitle } from '../lib/usePageTitle'

export default function SettingsPage() {
  usePageTitle('Your account')
  const { user, signOut } = useAuth()
  const feedback = useFeedback()
  if (!user) return null
  return (
    <>
      <PageHeader title="Your account" description="Change your details or password, and manage your data." />
      {/* Wide screens: the forms on the left, a summary of the account beside them (instead of an empty right half) */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <ProfileForm user={user} />
          <PasswordForm user={user} />
          <DataSection />
        </div>
        <aside className="flex flex-col gap-4 xl:sticky xl:top-8">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white" aria-hidden>
                {(user.full_name ?? user.email).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">{user.full_name ?? 'Your account'}</p>
                <p className="truncate text-sm text-ink-2">{user.email}</p>
              </div>
            </div>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Member since</dt><dd className="text-ink">{formatDate(user.created_at)}</dd></div>
              {user.phone && <div className="flex justify-between gap-3"><dt className="text-ink-3">Mobile</dt><dd className="font-mono text-ink">{prettyPhone(user.phone)}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-ink-3">Email can’t be changed, since it identifies your reports.</p>
            <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
              <Button variant="secondary" icon={<MessageSquareHeart className="size-4" />} onClick={feedback.open}>Send feedback</Button>
              <Button variant="secondary" icon={<LogOut className="size-4" />} onClick={signOut}>Sign out</Button>
            </div>
          </Card>
          <div className="lg:hidden"><HelplineNote /></div>
        </aside>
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
    <Section title="Your details" description="Your state helps us see where scams are spreading. Only our team sees these details.">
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
  const { replaceToken } = useAuth()
  const empty = { current_password: '', new_password: '', confirm_new_password: '' }
  const [f, setF] = useState(empty)
  const [errors, setErrors] = useState<Partial<Record<keyof typeof empty, string>>>({})
  const ctx = { email: user.email, name: user.full_name ?? undefined, phone: user.phone ?? undefined }

  const change = useMutation({
    mutationFn: () => api.post<Token>('/v1/auth/change-password', f),
    onSuccess: (t) => {
      replaceToken(t) // this device stays signed in; every other device is signed out
      setF(empty); setErrors({})
      toast('Password changed. You’ve been signed out on other devices.')
    },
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
    <Section title="Password" description="Use a password you don’t use on any other website. Changing it signs you out on your other devices.">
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

function DataSection() {
  const toast = useToast()
  const { replaceToken } = useAuth()
  const [deleting, setDeleting] = useState(false)

  const download = useMutation({
    mutationFn: () => api.get<unknown>('/v1/auth/me/export'),
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: 'scamshield-my-data.json' })
      a.click()
      URL.revokeObjectURL(url)
      toast('Your data is downloading')
    },
  })
  const logoutAll = useMutation({
    mutationFn: () => api.post<Token>('/v1/auth/logout-all'),
    onSuccess: (t) => { replaceToken(t); toast('Signed out on all other devices') },
  })
  const error = [download.error, logoutAll.error].find((e) => e instanceof ApiError) as ApiError | undefined

  return (
    <Section title="Your data and privacy" description="See what we hold about you, or leave ScamShield. Read the privacy policy for details.">
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error.message}</Alert>}
        <Row title="Download my data" body="Your details, reports, feedback and check history, as a file.">
          <Button variant="secondary" icon={<Download className="size-4" />} loading={download.isPending} onClick={() => download.mutate()}>Download</Button>
        </Row>
        <Row title="Sign out of all other devices" body="Use this if you lost your phone or signed in on a shared computer.">
          <Button variant="secondary" icon={<MonitorSmartphone className="size-4" />} loading={logoutAll.isPending} onClick={() => logoutAll.mutate()}>Sign out others</Button>
        </Row>
        <Row title="Delete my account" body="Removes your account and details for good. Reports already confirmed as scams stay, without your name, to keep warning others.">
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setDeleting(true)}>Delete account</Button>
        </Row>
        <SiteLinks />
      </div>
      {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
    </Section>
  )
}

function Row({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-line pb-4 last-of-type:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium text-ink">{title}</p>
        <p className="mt-0.5 text-sm text-ink-2">{body}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})

  // No close() in a cleanup: React runs effects twice in development, and closing fires onClose, which would
  // unmount the dialog the moment it opened. Removing the element on unmount closes it anyway.
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal()
  }, [])

  const remove = useMutation({
    mutationFn: () => api.post('/v1/auth/delete-account', { password, confirm }),
    onSuccess: () => {
      clearSession()
      forgetDevice()
      clearRecent()
      qc.clear()
      navigate('/', { replace: true })
      toast('Your account has been deleted')
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 422) setErrors({ password: err.fieldMessage('password'), confirm: err.fieldMessage('confirm') })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = {
      password: password ? undefined : 'Enter your password.',
      confirm: confirm.trim().toUpperCase() === 'DELETE' ? undefined : 'Type DELETE to confirm.',
    }
    setErrors(next)
    if (!next.password && !next.confirm) remove.mutate()
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="delete-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-pop backdrop:bg-ink/40">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-5 sm:p-6">
        <h2 id="delete-title" className="text-lg font-semibold">Delete your account?</h2>
        <Alert tone="danger" title="This can’t be undone">
          Your details, feedback and reports that aren’t confirmed yet will be deleted. Confirmed scam reports stay without your name.
          You can <strong className="font-medium text-ink">download your data</strong> first if you want a copy.
        </Alert>
        <PasswordField label="Your password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password}
          autoComplete="current-password" maxLength={64} autoFocus />
        <InputField label="Type DELETE to confirm" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} autoCapitalize="characters" autoComplete="off" maxLength={10} />
        {remove.error instanceof ApiError && remove.error.status !== 422 && <Alert tone="danger">{remove.error.message}</Alert>}
        <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => ref.current?.close()}>Keep my account</Button>
          <Button type="submit" variant="danger" loading={remove.isPending}>Delete for good</Button>
        </div>
      </form>
    </dialog>
  )
}
