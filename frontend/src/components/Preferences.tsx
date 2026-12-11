import clsx from 'clsx'
import { Check, Globe } from 'lucide-react'
import { useRef } from 'react'
import { LANGUAGES, useI18n } from '../lib/i18n'
import { TEXT_SIZES, setTextSize, useTextSize } from '../lib/textSize'
import { useFeedback } from './feedback'

const SIZE_KEY = { normal: 'pref.text_normal', large: 'pref.text_large', larger: 'pref.text_larger' } as const
const SIZE_SAMPLE = { normal: 'text-sm', large: 'text-base', larger: 'text-lg' } as const

/**
 * Language and text size in one place, reachable from every main screen. Uses <details> so it works with keyboard and
 * screen readers without extra code; it closes after a choice.
 */
export function Preferences({ align = 'right', compact = false }: { align?: 'left' | 'right'; compact?: boolean }) {
  const { lang, setLang, t } = useI18n()
  const size = useTextSize()
  const feedback = useFeedback()
  const ref = useRef<HTMLDetailsElement>(null)
  const current = LANGUAGES.find((l) => l.code === lang)!
  const close = () => { if (ref.current) ref.current.open = false }

  return (
    <details ref={ref} className="relative">
      <summary
        className="flex h-10 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong px-3 text-sm font-medium text-ink hover:bg-sunken [&::-webkit-details-marker]:hidden"
        aria-label={t('pref.title')}
      >
        <Globe className="size-4 text-ink-2" aria-hidden />
        <span className={clsx(compact && 'sr-only sm:not-sr-only')}>{current.name}</span>
        <span className={clsx('text-ink-3', compact && 'hidden sm:inline')} aria-hidden>· A</span>
      </summary>
      {/* In the phone top bar the button sits mid-screen, so the menu spans the screen width there instead of
          hanging off the left edge */}
      <div className={clsx('z-50 rounded-xl border border-line bg-surface p-3 shadow-pop',
        compact ? 'fixed inset-x-4 top-16 sm:absolute sm:inset-x-auto sm:top-auto sm:mt-2 sm:w-72' : 'absolute mt-2 w-[min(18rem,calc(100vw-2rem))]',
        compact && (align === 'right' ? 'sm:right-0' : 'sm:left-0'),
        !compact && (align === 'right' ? 'right-0' : 'left-0'))}>
        <p className="px-1 text-xs font-semibold tracking-[0.06em] text-ink-3 uppercase">{t('pref.language')}</p>
        <ul className="mt-1 grid grid-cols-2 gap-1" role="listbox" aria-label={t('pref.language')}>
          {LANGUAGES.map((l) => (
            <li key={l.code}>
              <button type="button" role="option" aria-selected={l.code === lang} lang={l.code}
                onClick={() => { setLang(l.code); close() }}
                className={clsx('flex h-10 w-full cursor-pointer items-center justify-between rounded-md px-2.5 text-left text-[15px]',
                  l.code === lang ? 'bg-brand-soft font-medium text-brand' : 'text-ink hover:bg-sunken')}>
                {l.name}
                {l.code === lang && <Check className="size-4" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 px-1 text-xs font-semibold tracking-[0.06em] text-ink-3 uppercase">{t('pref.text_size')}</p>
        <div className="mt-1 grid grid-cols-3 gap-1" role="radiogroup" aria-label={t('pref.text_size')}>
          {TEXT_SIZES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => setTextSize(s)}
              className={clsx('flex h-12 cursor-pointer flex-col items-center justify-center rounded-md border text-xs',
                size === s ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-2 hover:bg-sunken')}>
              <span className={clsx('font-semibold leading-none', SIZE_SAMPLE[s])} aria-hidden>A</span>
              {t(SIZE_KEY[s])}
            </button>
          ))}
        </div>
        {lang !== 'en' && (
          <p className="mt-3 border-t border-line px-1 pt-2 text-xs text-ink-3">
            {t('pref.beta')}{' '}
            <button type="button" onClick={() => { close(); feedback.open() }} className="cursor-pointer font-medium text-brand underline underline-offset-2">
              {t('pref.report_wording')}
            </button>
          </p>
        )}
      </div>
    </details>
  )
}
