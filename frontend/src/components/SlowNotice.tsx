import { Coffee } from 'lucide-react'
import { useEffect, useState } from 'react'

/** True once `pending` has lasted longer than `delayMs`. */
export function useSlow(pending: boolean, delayMs = 4000): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!pending) {
      setSlow(false)
      return
    }
    const t = window.setTimeout(() => setSlow(true), delayMs)
    return () => window.clearTimeout(t)
  }, [pending, delayMs])
  return slow
}

/**
 * On a free host the server sleeps after a quiet spell and needs up to a minute to wake. Without this, a slow first
 * answer looks like a broken site; with it, people know to wait.
 */
export function SlowNotice({ pending, className = '' }: { pending: boolean; className?: string }) {
  const slow = useSlow(pending)
  if (!slow) return null
  return (
    <p role="status" className={`flex items-start gap-2 rounded-md border border-line bg-paper px-3 py-2 text-sm text-ink-2 ${className}`}>
      <Coffee className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
      <span>Waking up the server… This can take up to a minute after a quiet spell. Thanks for waiting.</span>
    </p>
  )
}
