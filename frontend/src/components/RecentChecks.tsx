import clsx from 'clsx'
import { History, ShieldAlert, ShieldCheck, ShieldQuestion, TriangleAlert } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { timeAgo } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { clearRecent, loadRecent, onRecentChange, type RecentCheck } from '../lib/recent'
import { Card } from './ui'

let snapshot = loadRecent()
let raw = JSON.stringify(snapshot)
function getSnapshot() {
  const now = JSON.stringify(loadRecent())
  if (now !== raw) { raw = now; snapshot = JSON.parse(now) }
  return snapshot
}

const LOOK = {
  high_risk: { icon: ShieldAlert, cls: 'text-danger', word: 'verdict.label.high_risk' },
  suspicious: { icon: TriangleAlert, cls: 'text-warn', word: 'verdict.label.suspicious' },
  likely_safe: { icon: ShieldCheck, cls: 'text-safe', word: 'recent.no_signs' },
} as const

/** The last few checks, kept only in this browser. Tap one to check it again. */
export function RecentChecks({ onPick }: { onPick: (r: RecentCheck) => void }) {
  const { t } = useI18n()
  const items = useSyncExternalStore(onRecentChange, getSnapshot)
  if (!items.length) return null
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-ink"><History className="size-4 text-ink-3" aria-hidden /> {t('recent.title')}</h2>
        <button type="button" onClick={clearRecent} className="min-h-9 cursor-pointer text-sm font-medium text-brand underline-offset-2 hover:underline">{t('recent.clear')}</button>
      </div>
      <ul className="mt-3 flex flex-col divide-y divide-line">
        {items.map((r) => {
          const look = r.unknown ? { icon: ShieldQuestion, cls: 'text-ink-3', word: 'verdict.label.unknown' as const } : LOOK[r.verdict]
          const Icon = look.icon
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onPick(r)} className="flex w-full cursor-pointer items-start gap-3 py-2.5 text-left hover:bg-paper">
                <Icon className={clsx('mt-0.5 size-4 shrink-0', look.cls)} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] text-ink">{r.summary}</span>
                  <span className="block text-xs text-ink-3"><span className={look.cls}>{t(look.word)}</span> · {timeAgo(new Date(r.at).toISOString())}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-ink-3">{t('recent.note')}</p>
    </Card>
  )
}
