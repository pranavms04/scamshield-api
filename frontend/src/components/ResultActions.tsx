import { Flag, MessageCircleWarning, PhoneCall, Share2 } from 'lucide-react'
import type { CheckInput } from '../lib/recent'
import type { CheckResponse } from '../lib/types'
import { isUnknownResult, warningText } from '../lib/verdictHelpers'

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-[15px] font-medium transition-colors duration-150 cursor-pointer'

/**
 * What to DO, right under the answer. A scam spreads through family WhatsApp groups, so a warning should too.
 * Scam alert: Warn family, Report it, Call 1930. Be careful: Warn family, Report it. Not reported yet: Report it.
 */
export function ResultActions({ result, input, onReport }: { result: CheckResponse; input: CheckInput; onReport: () => void }) {
  const unknown = isUnknownResult(result)
  if (result.verdict === 'likely_safe' && !unknown) return null
  const warn = result.verdict !== 'likely_safe'
  const text = warn ? warningText(result, input, window.location.origin) : ''
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap" aria-label="What you can do now">
      {warn && (
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer noopener"
          className={`${btn} bg-[#128C4A] text-white hover:bg-[#0f7a40]`}>
          <MessageCircleWarning className="size-4" aria-hidden /> Warn my family on WhatsApp
        </a>
      )}
      {warn && canShare && (
        <button type="button" onClick={() => void navigator.share({ title: 'Scam warning', text }).catch(() => {})}
          className={`${btn} border border-line-strong bg-surface text-ink hover:bg-sunken`}>
          <Share2 className="size-4" aria-hidden /> Share another way
        </button>
      )}
      <button type="button" onClick={onReport} className={`${btn} border border-line-strong bg-surface text-ink hover:bg-sunken`}>
        <Flag className="size-4" aria-hidden /> {unknown ? 'Got a scam from it? Report it' : 'Report it'}
      </button>
      {result.verdict === 'high_risk' && (
        <a href="tel:1930" className={`${btn} border border-danger/30 bg-danger-soft text-danger hover:bg-danger/10`}>
          <PhoneCall className="size-4" aria-hidden /> Lost money? Call 1930
        </a>
      )}
    </div>
  )
}
