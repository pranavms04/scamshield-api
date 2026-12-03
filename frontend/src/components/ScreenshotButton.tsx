import { ImageUp } from 'lucide-react'
import { useRef } from 'react'
import { useI18n } from '../lib/i18n'
import type { useScreenshotReader } from '../lib/ocr'

export function ScreenshotButton({ reader }: { reader: ReturnType<typeof useScreenshotReader> }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const { state, read, busy } = reader
  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('shot.button')}
        data-testid="screenshot-input"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = '' // the same picture can be picked again
          if (f) void read(f)
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-sunken disabled:cursor-wait disabled:opacity-60"
      >
        <ImageUp className="size-4" aria-hidden /> {t('shot.button')}
      </button>
      <p className="text-xs text-ink-3" role="status" aria-live="polite">
        {state.kind === 'loading' && t('shot.loading')}
        {state.kind === 'reading' && t('shot.reading', { pct: state.pct })}
        {state.kind === 'done' && <span className="text-ink-2">{t('shot.done')}</span>}
        {state.kind === 'error' && <span className="text-danger">{t(state.key)}</span>}
        {state.kind === 'idle' && t('shot.hint')}
      </p>
    </div>
  )
}
