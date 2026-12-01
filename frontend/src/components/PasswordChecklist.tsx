import clsx from 'clsx'
import { Check, Circle } from 'lucide-react'
import type { PasswordRule } from '../lib/validation'

export function PasswordChecklist({ rules, id }: { rules: PasswordRule[]; id?: string }) {
  const done = rules.filter((r) => r.ok).length
  return (
    <div id={id} className="rounded-md border border-line bg-paper px-3 py-2.5">
      <div className="mb-2 flex gap-1" aria-hidden>
        {rules.map((r, i) => (
          <span key={r.id} className={clsx('h-1 flex-1 rounded-full transition-colors duration-200', i < done ? (done === rules.length ? 'bg-safe' : 'bg-ink-2') : 'bg-line')} />
        ))}
      </div>
      <ul className="grid gap-1 text-[13px]" aria-label="Password requirements">
        {rules.map((r) => (
          <li key={r.id} className={clsx('flex items-start gap-2', r.ok ? 'text-safe' : 'text-ink-2')}>
            {r.ok ? <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <Circle className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />}
            <span>{r.label}<span className="sr-only">{r.ok ? ' — done' : ' — not yet'}</span></span>
          </li>
        ))}
      </ul>
    </div>
  )
}
