/** Screenshot checks: read the text in a picture, on the device (tesseract.js, loaded only when used). */
import { useState } from 'react'
import { useI18n, type Lang } from './i18n'
import type { MessageKey } from './locales/en'

/** Tesseract language packs for the page languages; English is always included (bank names, links, numbers). */
const OCR_LANG: Record<Lang, string> = { en: 'eng', hi: 'hin', ml: 'mal', ta: 'tam', te: 'tel', bn: 'ben', mr: 'mar' }
export const ocrLanguages = (lang: Lang) => (lang === 'en' ? 'eng' : `eng+${OCR_LANG[lang]}`)

/** Clean up what OCR returns: join broken lines, drop empty ones, keep it within the message limit. */
export function cleanOcrText(text: string): string {
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, 2000)
}

/**
 * Read the text in a picture, on this device. The OCR engine (tesseract.js) loads only when someone uses it, and the
 * picture never leaves the browser: only the reading engine and language files are downloaded (once, then cached).
 */
export async function readImageText(file: Blob, lang: Lang, onProgress: (pct: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker(ocrLanguages(lang), 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(Math.round(m.progress * 100))
    },
  })
  try {
    const { data } = await worker.recognize(file)
    return cleanOcrText(data.text)
  } finally {
    await worker.terminate()
  }
}

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'reading'; pct: number } | { kind: 'done' } | { kind: 'error'; key: MessageKey }

/** Hook + button: pick (or paste) a screenshot, get its text. */
export function useScreenshotReader(onText: (text: string) => void) {
  const { lang } = useI18n()
  const [state, setState] = useState<State>({ kind: 'idle' })

  async function read(file: File | Blob) {
    if (!file.type.startsWith('image/')) return setState({ kind: 'error', key: 'shot.not_image' })
    setState({ kind: 'loading' })
    try {
      const text = await readImageText(file, lang, (pct) => setState({ kind: 'reading', pct }))
      if (text.replace(/\W/g, '').length < 4) return setState({ kind: 'error', key: 'shot.failed' })
      onText(text)
      setState({ kind: 'done' })
    } catch {
      setState({ kind: 'error', key: 'shot.failed' })
    }
  }

  return { state, read, reset: () => setState({ kind: 'idle' }), busy: state.kind === 'loading' || state.kind === 'reading' }
}

