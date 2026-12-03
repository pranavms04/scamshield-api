import { Square, Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LANGUAGES, useI18n, type Lang, type T } from '../lib/i18n'

/** The device voice for a language (e.g. "hi-IN"), if this phone or computer has one. */
export function findVoice(voices: SpeechSynthesisVoice[], speech: string): SpeechSynthesisVoice | undefined {
  const want = speech.toLowerCase()
  const base = want.split('-')[0]
  const norm = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase()
  return voices.find((v) => norm(v) === want) ?? voices.find((v) => norm(v).split('-')[0] === base)
}

const speechOf = (lang: Lang) => LANGUAGES.find((l) => l.code === lang)?.speech ?? 'en-IN'

/**
 * "Read aloud": the browser's own free text-to-speech, nothing sent anywhere. Reads in the chosen language when the
 * device has a voice for it; otherwise reads the English text and says so.
 * `build` turns a translator into the words to read, so it can be built in either language.
 */
export function ReadAloud({ build, resetKey }: { build: (t: T) => string; resetKey?: unknown }) {
  const { lang, t, tIn } = useI18n()
  const [speaking, setSpeaking] = useState(false)
  const [noVoice, setNoVoice] = useState(false)
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined

  // Stop talking when the result or language changes, or the page is left
  useEffect(() => () => { synth?.cancel(); setSpeaking(false) }, [synth, resetKey, lang])
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return null

  /** Voices often load a moment after the page; wait for them (up to 1.5 s) before deciding one is missing. */
  async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
    const now = synth!.getVoices()
    if (now.length) return now
    return new Promise((resolve) => {
      const done = () => { synth!.removeEventListener?.('voiceschanged', done); resolve(synth!.getVoices()) }
      synth!.addEventListener?.('voiceschanged', done)
      setTimeout(done, 1500)
    })
  }

  async function start() {
    synth!.cancel()
    setSpeaking(true)
    const voices = await loadVoices()
    let voice = findVoice(voices, speechOf(lang))
    let text = build(t)
    let speech = speechOf(lang)
    // No voice for this language on this device: read the English text with an English voice, and say how to add one.
    const missing = lang !== 'en' && voices.length > 0 && !voice
    if (missing) {
      voice = findVoice(voices, 'en-IN') ?? findVoice(voices, 'en')
      text = build((k, v) => tIn('en', k, v))
      speech = 'en-IN'
    }
    setNoVoice(missing)
    const u = new SpeechSynthesisUtterance(text)
    u.lang = speech
    if (voice) u.voice = voice
    u.rate = 0.9 // a little slower: easier to follow
    u.onend = u.onerror = () => setSpeaking(false)
    synth!.speak(u)
  }

  function stop() {
    synth!.cancel()
    setSpeaking(false)
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={speaking ? stop : () => void start()}
        aria-pressed={speaking}
        className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-sunken"
      >
        {speaking ? <Square className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
        {speaking ? t('read.stop') : t('read.aloud')}
      </button>
      {noVoice && (
        <p role="status" className="max-w-prose text-xs text-ink-3">
          {t('read.no_voice')} {t('read.add_voice')}
        </p>
      )}
    </div>
  )
}
