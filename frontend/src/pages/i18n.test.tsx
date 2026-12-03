import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppLayout } from '../components/AppLayout'
import { findVoice } from '../components/ReadAloud'
import { cleanOcrText, ocrLanguages } from '../lib/ocr'
import { VerdictPanel } from '../components/Verdict'
import { I18nProvider, LANGUAGES, flagText, signText, translate, type T } from '../lib/i18n'
import { bn } from '../lib/locales/bn'
import { en } from '../lib/locales/en'
import { hi } from '../lib/locales/hi'
import { ml } from '../lib/locales/ml'
import { mr } from '../lib/locales/mr'
import { ta } from '../lib/locales/ta'
import { te } from '../lib/locales/te'
import type { CheckResponse } from '../lib/types'
import { renderApp } from '../test/utils'
import CheckPage from './CheckPage'

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async () => ({
    recognize: async () => ({ data: { text: 'Dear customer   your SBI KYC\n\n has expired. Update at bit.ly/sbi-kyc\n' } }),
    terminate: async () => {},
  })),
}))

const SCAM: CheckResponse = {
  risk_score: 0.86, verdict: 'high_risk', detected_entities: { url: ['bob-netbanking-secure.xyz'] },
  signals: { classifier_probability: 0.9, rule_flags: ['Asks for your OTP, PIN or password'], similar_scams: [], reputation: [],
    link_checks: [{ url: 'bob-netbanking-secure.xyz', score: 0.8, expanded_to: null, domain_age_days: 3, safe_browsing: null, attribution: null,
      signs: [{ code: 'brand_in_name', label: 'Has Bank of Baroda inside its name but isn’t the official website', params: { brand: 'Bank of Baroda' } }] }] },
  explanation: { scam_type: 'kyc_update', red_flags: [], advice: '', source: 'rules' }, cached: false, latency_ms: 40,
}

const LOCALES = { hi, ml, ta, te, bn, mr }
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
const enT: T = (k, v) => translate('en', k, v)
const hiT: T = (k, v) => translate('hi', k, v)

afterEach(() => { document.documentElement.lang = 'en'; delete document.documentElement.dataset.textSize })

describe('Translations', () => {
  it('every language uses only real keys, keeps every {value}, and covers every key', () => {
    for (const [code, cat] of Object.entries(LOCALES)) {
      for (const [key, text] of Object.entries(cat)) {
        expect(key in en, `${code}: unknown key ${key}`).toBe(true)
        expect(holes(text!), `${code}: ${key}`).toBe(holes(en[key as keyof typeof en]))
      }
      expect(Object.keys(en).filter((k) => !(k in cat)), `${code} missing`).toEqual([])
    }
  })

  it('fills in values and falls back to English for a missing key', () => {
    expect(translate('hi', 'check.try_in', { s: 20 })).toBe('20 सेकंड बाद फिर कोशिश करें।')
    expect(translate('en', 'src.reports', { n: 3 })).toBe('reports from people (3)')
    // a language without the key: English instead of a blank or the raw key
    expect(translate('hi', 'zz.none' as never)).toBe('zz.none')
  })

  it('phrases link warning signs from their details, in any language', () => {
    const sign = SCAM.signals.link_checks![0].signs[0]
    expect(signText(sign, enT)).toBe('Has Bank of Baroda inside its name but isn’t the official website')
    expect(signText(sign, hiT)).toContain('Bank of Baroda')
    expect(signText(sign, hiT)).not.toBe(sign.label)
    expect(signText({ code: 'new_domain', label: 'x', params: { days: 3, via_short_link: true } }, enT))
      .toBe('Behind the short link: This website was created 3 days ago')
    // details missing (older server) or an unknown sign: the server's own words
    expect(signText({ code: 'new_domain', label: 'Created 3 days ago' }, hiT)).toBe('Created 3 days ago')
    expect(signText({ code: 'brand_new_trick', label: 'Something new' }, hiT)).toBe('Something new')
  })

  it('translates the server’s message warning signs by their English wording', () => {
    expect(flagText('Asks for your OTP, PIN or password', hiT)).toBe(hi['flag.otp'])
    expect(flagText('Some new rule', hiT)).toBe('Some new rule')
  })
})

describe('Language and text size', () => {
  it('switching to Hindi changes the page, sets <html lang> and is remembered', async () => {
    const user = userEvent.setup()
    renderApp(<Routes><Route path="/" element={<AppLayout />}><Route index element={<CheckPage />} /></Route></Routes>)
    expect(screen.getByRole('heading', { name: en['check.title'] })).toBeInTheDocument()

    await user.click(screen.getAllByLabelText(en['pref.title'])[0])
    await user.click(screen.getAllByRole('option', { name: 'हिन्दी' })[0])

    expect(await screen.findByRole('heading', { name: hi['check.title'] })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: new RegExp(hi['check.check_now']!) })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('hi')
    expect(localStorage.getItem('scamshield.lang')).toBe('hi')
  })

  it('a saved language is used on the next visit', () => {
    localStorage.setItem('scamshield.lang', 'ta')
    renderApp(<CheckPage />)
    expect(screen.getByRole('heading', { name: ta['check.title'] })).toBeInTheDocument()
  })

  it('larger text is applied to the whole page and remembered', async () => {
    const user = userEvent.setup()
    renderApp(<Routes><Route path="/" element={<AppLayout />} /></Routes>)
    await user.click(screen.getAllByLabelText(en['pref.title'])[0])
    await user.click(screen.getAllByRole('radio', { name: /Larger/ })[0])
    expect(document.documentElement.dataset.textSize).toBe('larger')
    expect(localStorage.getItem('scamshield.textSize')).toBe('larger')
  })
})

describe('Read aloud', () => {
  const spoken: SpeechSynthesisUtterance[] = []
  function fakeSpeech(langs: string[]) {
    spoken.length = 0
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; lang = ''; voice: unknown = null; rate = 1; onend = null; onerror = null
      constructor(text: string) { this.text = text } })
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => langs.map((lang) => ({ lang, name: lang })),
      speak: (u: SpeechSynthesisUtterance) => spoken.push(u),
      cancel: vi.fn(),
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('finds the device voice for a language', () => {
    const voices = [{ lang: 'en_US' }, { lang: 'hi-IN' }] as SpeechSynthesisVoice[]
    expect(findVoice(voices, 'hi-IN')?.lang).toBe('hi-IN')
    expect(findVoice(voices, 'en-IN')?.lang).toBe('en_US')
    expect(findVoice(voices, 'ta-IN')).toBeUndefined()
  })

  it('reads the answer and what to do in the chosen language', async () => {
    fakeSpeech(['en-IN', 'hi-IN'])
    localStorage.setItem('scamshield.lang', 'hi')
    const user = userEvent.setup()
    render(<I18nProvider><VerdictPanel result={SCAM} compact /></I18nProvider>)
    await user.click(screen.getByRole('button', { name: hi['read.aloud'] }))
    await waitFor(() => expect(spoken).toHaveLength(1))
    expect(spoken[0].lang).toBe('hi-IN')
    expect(spoken[0].text).toContain(hi['verdict.headline.high_risk']!.replace(/।$/, ''))
    expect(spoken[0].text).toContain(hi['step.call_1930']!)
    expect(screen.getByRole('button', { name: hi['read.stop'] })).toBeInTheDocument()
  })

  it('without a voice for the language, reads English and says so', async () => {
    fakeSpeech(['en-IN'])
    localStorage.setItem('scamshield.lang', 'ml')
    const user = userEvent.setup()
    render(<I18nProvider><VerdictPanel result={SCAM} compact /></I18nProvider>)
    await user.click(screen.getByRole('button', { name: ml['read.aloud'] }))
    await waitFor(() => expect(spoken).toHaveLength(1))
    expect(spoken[0].lang).toBe('en-IN')
    expect(spoken[0].text).toContain('This is very likely a scam')
    expect(screen.getByText(new RegExp(ml['read.no_voice']!))).toHaveTextContent('Spoken Content')
  })

  it('waits for voices that load late, then uses the right one', async () => {
    fakeSpeech([])
    const late = [{ lang: 'ta-IN', name: 'ta' }]
    const listeners: (() => void)[] = []
    Object.assign(window.speechSynthesis, {
      addEventListener: (_: string, f: () => void) => listeners.push(f), removeEventListener: () => {},
    })
    localStorage.setItem('scamshield.lang', 'ta')
    const user = userEvent.setup()
    render(<I18nProvider><VerdictPanel result={SCAM} compact /></I18nProvider>)
    await user.click(screen.getByRole('button', { name: ta['read.aloud'] }))
    ;(window.speechSynthesis as unknown as { getVoices: () => unknown[] }).getVoices = () => late
    listeners.forEach((f) => f())
    await waitFor(() => expect(spoken).toHaveLength(1))
    expect(spoken[0].lang).toBe('ta-IN')
    expect((spoken[0].voice as { lang: string }).lang).toBe('ta-IN')
    expect(screen.queryByText(new RegExp(ta['read.no_voice']!))).not.toBeInTheDocument()
  })

  it('is hidden when the browser can’t speak', () => {
    vi.stubGlobal('speechSynthesis', undefined)
    render(<I18nProvider><VerdictPanel result={SCAM} compact /></I18nProvider>)
    expect(screen.queryByRole('button', { name: en['read.aloud'] })).not.toBeInTheDocument()
  })
})

describe('Screenshot checks', () => {
  it('picks reading languages and tidies the text', () => {
    expect(ocrLanguages('en')).toBe('eng')
    expect(ocrLanguages('hi')).toBe('eng+hin')
    expect(LANGUAGES.every((l) => ocrLanguages(l.code).startsWith('eng'))).toBe(true)
    expect(cleanOcrText('  a   b \n\n\n c ')).toBe('a b\nc')
    expect(cleanOcrText('x'.repeat(3000))).toHaveLength(2000)
  })

  it('reads a screenshot on the device and puts the text in the message box', async () => {
    const user = userEvent.setup()
    renderApp(<CheckPage />)
    const file = new File(['png'], 'scam.png', { type: 'image/png' })
    await user.upload(screen.getByTestId('screenshot-input'), file)
    const box = screen.getByLabelText(en['check.message_label']) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('Dear customer your SBI KYC\nhas expired. Update at bit.ly/sbi-kyc'))
    expect(screen.getByText(en['shot.done'])).toBeInTheDocument()
  })

  it('a pasted picture is read too', async () => {
    renderApp(<CheckPage />)
    const box = screen.getByLabelText(en['check.message_label']) as HTMLTextAreaElement
    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    box.focus()
    const evt = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }
    evt.clipboardData = { items: [{ type: 'image/png', getAsFile: () => file }] }
    box.dispatchEvent(evt)
    await waitFor(() => expect(box.value).toContain('SBI KYC'))
  })

  it('says so when the file isn’t a picture', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderApp(<CheckPage />)
    await user.upload(screen.getByTestId('screenshot-input'), new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    expect(await screen.findByText(en['shot.not_image'])).toBeInTheDocument()
  })
})
