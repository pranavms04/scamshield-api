import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldAlert, XCircle } from 'lucide-react'
import {
  forwardRef, useId, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { STATUS_LABEL, VERDICT_LABEL } from '../lib/format'
import type { ReportStatus, Verdict } from '../lib/types'

/* ---------------- Buttons ---------------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'md' | 'sm'

const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 ' +
  'disabled:opacity-55 disabled:cursor-not-allowed select-none whitespace-nowrap cursor-pointer'
const btnVariant: Record<Variant, string> = {
  primary: 'bg-brand text-white shadow-sm hover:bg-brand-hover active:scale-[0.98] transition-transform',
  secondary: 'bg-surface text-brand-ink border border-line-strong hover:bg-brand-soft hover:border-brand/30',
  ghost: 'text-ink-2 hover:text-ink hover:bg-sunken',
  danger: 'bg-surface text-danger border border-line-strong hover:bg-danger-soft hover:border-danger/40',
}
const btnSize: Record<Size, string> = { md: 'h-12 px-5 text-base sm:h-11 sm:text-[15px]', sm: 'h-10 px-3.5 text-sm sm:h-9' }

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
}

export function Button({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      className={clsx(btnBase, btnVariant[variant], btnSize[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
}

export function ButtonLink({ variant = 'primary', size = 'md', className, ...rest }: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={clsx(btnBase, btnVariant[variant], btnSize[size], className)} {...rest} />
}

/* ---------------- Form fields ---------------- */

interface FieldShellProps {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode
  className?: string
}

export function FieldShell({ label, hint, error, optional, children, className }: FieldShellProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errId = error ? `${id}-err` : undefined
  const describedBy = [errId, hintId].filter(Boolean).join(' ') || undefined
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[15px] font-medium text-ink">
        {label}
        {optional && <span className="ml-1.5 font-normal text-ink-3">(optional)</span>}
      </label>
      {children({ id, describedBy, invalid: !!error })}
      {error ? (
        <p id={errId} className="flex items-start gap-1.5 text-sm text-danger" role="alert">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-ink-3">{hint}</p>
      ) : null}
    </div>
  )
}

const controlBase =
  'w-full rounded-lg border bg-surface px-3.5 text-base text-ink placeholder:text-ink-3/70 ' +
  'transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-3 ' +
  'disabled:bg-sunken disabled:text-ink-3'
const controlState = (invalid: boolean) =>
  invalid
    ? 'border-danger focus:border-danger focus:ring-danger/15'
    : 'border-line-strong hover:border-ink-3 focus:border-brand focus:ring-brand/15'

interface InputFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'children'> {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
  mono?: boolean
  trailing?: ReactNode
}

export const InputField = forwardRef<HTMLInputElement, InputFieldProps>(function InputField(
  { label, hint, error, optional, mono, trailing, className, ...rest }, ref,
) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <input
            ref={ref}
            id={id}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={clsx(controlBase, controlState(invalid), 'h-12', mono && 'font-mono', trailing && 'pr-16')}
            {...rest}
          />
          {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>}
        </div>
      )}
    </FieldShell>
  )
})

export function PasswordField(props: Omit<InputFieldProps, 'type' | 'trailing'>) {
  const [show, setShow] = useState(false)
  return (
    <InputField
      {...props}
      type={show ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="h-10 rounded-md px-3 text-sm font-medium text-brand hover:bg-brand-soft cursor-pointer"
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
        >
          {show ? 'Hide' : 'Show'}
        </button>
      }
    />
  )
}

interface TextareaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
  showCount?: boolean
}

export function TextareaField({ label, hint, error, optional, showCount, className, maxLength, value, ...rest }: TextareaFieldProps) {
  const len = typeof value === 'string' ? value.length : 0
  return (
    <FieldShell
      label={label}
      error={error}
      optional={optional}
      className={className}
      hint={
        hint || showCount ? (
          <span className="flex justify-between gap-4">
            <span>{hint}</span>
            {showCount && maxLength && <span className="tabular shrink-0">{len} / {maxLength}</span>}
          </span>
        ) : undefined
      }
    >
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          maxLength={maxLength}
          value={value}
          className={clsx(controlBase, controlState(invalid), 'min-h-28 py-2.5 leading-relaxed resize-y')}
          {...rest}
        />
      )}
    </FieldShell>
  )
}

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
}

export function SelectField({ label, hint, error, optional, className, children, ...rest }: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} className={className}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={clsx(controlBase, controlState(invalid), 'h-12 appearance-none bg-no-repeat pr-9',
            "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%2356657A' stroke-width='2' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-[right_0.75rem_center]")}
          {...rest}
        >
          {children}
        </select>
      )}
    </FieldShell>
  )
}

/* ---------------- Surfaces ---------------- */

export function Card({ className, children, as: As = 'section' }: { className?: string; children: ReactNode; as?: 'section' | 'div' | 'article' }) {
  return <As className={clsx('rounded-xl border border-line bg-surface shadow-card', className)}>{children}</As>
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">{eyebrow}</p>}
        <h1 className="text-2xl leading-tight font-semibold text-ink sm:text-[30px]">{title}</h1>
        {description && <p className="mt-2 text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  )
}

/* ---------------- Feedback ---------------- */

type Tone = 'info' | 'success' | 'warning' | 'danger'
const toneStyle: Record<Tone, string> = {
  info: 'bg-brand-soft border-brand/15 text-brand',
  success: 'bg-safe-soft border-safe/20 text-safe',
  warning: 'bg-warn-soft border-warn/20 text-warn',
  danger: 'bg-danger-soft border-danger/20 text-danger',
}
const toneIcon: Record<Tone, ReactNode> = {
  info: <Info className="size-5 shrink-0" aria-hidden />,
  success: <CheckCircle2 className="size-5 shrink-0" aria-hidden />,
  warning: <AlertTriangle className="size-5 shrink-0" aria-hidden />,
  danger: <XCircle className="size-5 shrink-0" aria-hidden />,
}

export function Alert({ tone = 'info', title, children, className }: { tone?: Tone; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={clsx('flex gap-3 rounded-md border px-4 py-3 text-sm', toneStyle[tone], className)}
    >
      {toneIcon[tone]}
      <div className="min-w-0 text-ink">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx(title && 'mt-0.5', 'text-ink-2')}>{children}</div>}
      </div>
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-ink-3" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded bg-sunken', className)} aria-hidden />
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-full bg-sunken text-ink-2">{icon}</div>
      <p className="font-semibold text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/* ---------------- Badges ---------------- */

const verdictStyle: Record<Verdict, string> = {
  likely_safe: 'bg-safe-soft text-safe',
  suspicious: 'bg-warn-soft text-warn',
  high_risk: 'bg-danger-soft text-danger',
}
const verdictIcon: Record<Verdict, ReactNode> = {
  likely_safe: <CheckCircle2 className="size-3.5" aria-hidden />,
  suspicious: <AlertTriangle className="size-3.5" aria-hidden />,
  high_risk: <ShieldAlert className="size-3.5" aria-hidden />,
}

export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold', verdictStyle[verdict], className)}>
      {verdictIcon[verdict]}
      {VERDICT_LABEL[verdict]}
    </span>
  )
}

const statusStyle: Record<ReportStatus, string> = {
  pending: 'bg-warn-soft text-warn',
  verified: 'bg-danger-soft text-danger',
  rejected: 'bg-surface text-ink-3 border border-line',
}

export function StatusBadge({ status }: { status: ReportStatus }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold', statusStyle[status])}>
      <span className={clsx('size-1.5 rounded-full', status === 'pending' ? 'bg-warn' : status === 'verified' ? 'bg-danger' : 'bg-line-strong')} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-2">{children}</kbd>
}
