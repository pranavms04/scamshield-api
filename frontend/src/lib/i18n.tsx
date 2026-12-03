/**
 * Languages: a tiny built-in translator (no library). Pick a language once; it's remembered on this device, sets
 * <html lang> (so screen readers and fonts pick the right script), and anything not translated yet shows in English.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { bn } from './locales/bn'
import { en, type MessageKey, type Messages } from './locales/en'
import { hi } from './locales/hi'
import { ml } from './locales/ml'
import { mr } from './locales/mr'
import { ta } from './locales/ta'
import { te } from './locales/te'
import type { ScamType } from './types'

export const LANGUAGES = [
  { code: 'en', name: 'English', speech: 'en-IN' },
  { code: 'hi', name: 'हिन्दी', speech: 'hi-IN' },
  { code: 'ml', name: 'മലയാളം', speech: 'ml-IN' },
  { code: 'ta', name: 'தமிழ்', speech: 'ta-IN' },
  { code: 'te', name: 'తెలుగు', speech: 'te-IN' },
  { code: 'bn', name: 'বাংলা', speech: 'bn-IN' },
  { code: 'mr', name: 'मराठी', speech: 'mr-IN' },
] as const
export type Lang = (typeof LANGUAGES)[number]['code']

const CATALOGS: Record<Lang, Partial<Messages>> = { en, hi, ml, ta, te, bn, mr }
const KEY = 'scamshield.lang'

export type Vars = Record<string, string | number>
export type T = (key: MessageKey, vars?: Vars) => string

export function translate(lang: Lang, key: MessageKey, vars?: Vars): string {
  const text = CATALOGS[lang]?.[key] ?? en[key] ?? key
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text
}

function initialLang(): Lang {
  const saved = localStorage.getItem(KEY)
  if (saved && saved in CATALOGS) return saved as Lang
  const browser = (navigator.language || 'en').slice(0, 2).toLowerCase()
  return (browser in CATALOGS ? browser : 'en') as Lang
}

interface I18n { lang: Lang; setLang: (l: Lang) => void; t: T; tIn: (lang: Lang, key: MessageKey, vars?: Vars) => string }
const Ctx = createContext<I18n | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const setLang = useCallback((l: Lang) => { localStorage.setItem(KEY, l); setLangState(l) }, [])
  const t = useCallback<T>((key, vars) => translate(lang, key, vars), [lang])
  const value = useMemo(() => ({ lang, setLang, t, tIn: translate }), [lang, setLang, t])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Works without the provider too (English), so components stay usable in tests and isolated renders. */
export function useI18n(): I18n {
  return useContext(Ctx) ?? { lang: 'en', setLang: () => {}, t: (k, v) => translate('en', k, v), tIn: translate }
}

// --- Server text -> the reader's language --------------------------------------------------------
// The server's message rules return fixed English labels; match them to keys.
const FLAG_KEYS: [MessageKey, string][] = [
  ['flag.rush', 'Tries to rush you'], ['flag.kyc', 'Asks you to update KYC'], ['flag.otp', 'Asks for your OTP'],
  ['flag.prize', 'Promises a prize'], ['flag.easy_money', 'Offers easy money'], ['flag.pay_to_receive', 'Says you must pay'],
  ['flag.short_link', 'Has a short or unusual link'], ['flag.impersonates', 'Pretends to be a bank'],
  ['flag.instant_loan', 'Offers an instant loan'],
]
export function flagText(label: string, t: T): string {
  const hit = FLAG_KEYS.find(([, start]) => label.startsWith(start))
  return hit ? t(hit[0]) : label
}

/** Link warning signs come with a code and details (brand, days, tld...), so any language can phrase them. */
export function signText(sign: { code: string; label: string; params?: Record<string, string | number | boolean> }, t: T): string {
  const key = `sign.${sign.code}` as MessageKey
  if (!(key in en)) return sign.label
  const vars = Object.fromEntries(Object.entries(sign.params ?? {}).filter(([, v]) => typeof v !== 'boolean')) as Vars
  const text = t(key, vars)
  if (/\{\w+\}/.test(text)) return sign.label // details missing (older server): use its own wording
  return sign.params?.via_short_link ? t('sign.via_short_link', { text }) : text
}

export const scamTypeText = (type: ScamType, t: T) => t(`scam.${type}` as MessageKey)
