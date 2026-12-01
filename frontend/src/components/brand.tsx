import clsx from 'clsx'
import { BadgeCheck, Lock, Phone, Wallet } from 'lucide-react'

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="7" fill={inverted ? '#FFFFFF' : '#1A4FD6'} />
        <path d="M16 6.5 8.5 9.4v6.1c0 4.7 3.1 8.6 7.5 10 4.4-1.4 7.5-5.3 7.5-10V9.4L16 6.5Z" fill="none"
          stroke={inverted ? '#1A4FD6' : '#FFFFFF'} strokeWidth="2" strokeLinejoin="round" />
        <path d="m12.4 16 2.5 2.5 4.8-5" fill="none" stroke={inverted ? '#1A4FD6' : '#FFFFFF'} strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className={clsx('text-[17px] font-semibold tracking-tight', inverted ? 'text-paper' : 'text-ink')}>ScamShield</span>
    </span>
  )
}

/** The real national helpline. Shown wherever someone may have already lost money. */
export function HelplineNote({ compact }: { compact?: boolean }) {
  return (
    <div className={clsx('rounded-md border border-line bg-paper', compact ? 'p-3 text-xs' : 'p-4 text-sm')}>
      <p className="flex items-center gap-1.5 font-semibold text-ink">
        <Phone className="size-3.5 text-danger" aria-hidden /> Lost money to a scam?
      </p>
      <p className="mt-1 text-ink-2">
        Call <a href="tel:1930" className="font-semibold text-ink underline underline-offset-2">1930</a> (toll-free) as soon
        as possible, or complain at{' '}
        <a href="https://cybercrime.gov.in" target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-2">
          cybercrime.gov.in
        </a>
        . The sooner you report, the better the chance of getting your money back.
      </p>
    </div>
  )
}

/** Short trust cues shown near forms: what we are, and what we never do. */
export function TrustStrip({ className }: { className?: string }) {
  const items = [
    { icon: <Wallet className="size-4" aria-hidden />, text: 'Free to use' },
    { icon: <Lock className="size-4" aria-hidden />, text: 'Your messages stay private' },
    { icon: <BadgeCheck className="size-4" aria-hidden />, text: 'We never ask for OTP or PIN' },
  ]
  return (
    <ul className={clsx('flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-2', className)}>
      {items.map((i) => (
        <li key={i.text} className="flex items-center gap-1.5"><span className="text-safe">{i.icon}</span>{i.text}</li>
      ))}
    </ul>
  )
}
