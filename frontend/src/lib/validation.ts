/**
 * Client-side checks that mirror the API's rules (app/schemas/auth.py, common.py),
 * so people see problems as they type. The server re-checks everything.
 */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const NAME_RE = /^[A-Za-z][A-Za-z .'-]*[A-Za-z.]$/
const CITY_RE = /^[A-Za-z][A-Za-z .-]*[A-Za-z]$/

/** First code point ("zero") of every non-ASCII decimal digit run in Unicode, generated from Python's
 *  unicodedata so the website converts digits exactly like the API's ascii_digits(). */
const DIGIT_ZEROS = [0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0, 0xF20, 0x1040, 0x1090, 0x17E0, 0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620, 0xA8D0, 0xA900, 0xA9D0, 0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0, 0x10D30, 0x11066, 0x110F0, 0x11136, 0x111D0, 0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x11730, 0x118E0, 0x11950, 0x11C50, 0x11D50, 0x11DA0, 0x11F50, 0x16A60, 0x16AC0, 0x16B50, 0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC, 0x1D7F6, 0x1E140, 0x1E2F0, 0x1E4F0, 0x1E950, 0x1FBF0]

/** Digits from any script (९८७६, ৯৮৭৬, ...) -> 0-9. */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (c) => {
    const code = c.codePointAt(0)!
    if (code < 0x80) return c
    for (let i = DIGIT_ZEROS.length - 1; i >= 0; i--) {
      if (DIGIT_ZEROS[i] <= code) return code - DIGIT_ZEROS[i] < 10 ? String(code - DIGIT_ZEROS[i]) : c
    }
    return c
  })
}

export function normalizePhone(raw: string): string | null {
  let d = asciiDigits(raw).replace(/[^0-9]/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d.length === 10 && /^[6-9]/.test(d) ? `+91${d}` : null
}

/** A number someone checks or reports: Indian, or international written with + or 00. Mirrors normalize_any_phone. */
export function normalizeAnyPhone(raw: string): string | null {
  const text = asciiDigits(raw).trim()
  const international = text.startsWith('+') || text.startsWith('00')
  let d = text.replace(/[^0-9]/g, '')
  if (international && d.startsWith('00')) d = d.slice(2)
  if (!international) {
    const indian = normalizePhone(text)
    if (indian) return indian
    return d.length === 11 && d[0] === '0' && /[2-9]/.test(d[1]) ? `+91${d.slice(1)}` : null
  }
  if (d.startsWith('91')) {
    const rest = d.slice(2)
    return rest.length === 10 && /^[2-9]/.test(rest) ? `+91${rest}` : null
  }
  return d.length >= 8 && d.length <= 15 && d[0] !== '0' ? `+${d}` : null
}

export function validateName(v: string): string | undefined {
  const s = v.trim().replace(/\s+/g, ' ')
  if (!s) return 'Please enter your name.'
  if (s.length < 2) return 'Your name looks too short.'
  if (s.length > 100) return 'Name must be at most 100 characters.'
  if (!NAME_RE.test(s)) return 'Please use letters only (no numbers or symbols).'
}

export function validateEmail(v: string): string | undefined {
  const s = v.trim()
  if (!s) return 'Please enter your email.'
  if (s.length > 254 || !EMAIL_RE.test(s)) return 'Please check your email. It should look like name@gmail.com.'
}

export function validatePhone(v: string): string | undefined {
  if (!v.trim()) return 'Please enter your mobile number.'
  if (!normalizePhone(v)) return 'Please enter a 10-digit mobile number, like 98765 43210.'
}

export function validateCity(v: string): string | undefined {
  const s = v.trim()
  if (!s) return
  if (s.length < 2 || s.length > 60) return 'Please check the city name.'
  if (!CITY_RE.test(s.replace(/\s+/g, ' '))) return 'Please use letters only.'
}

const COMMON = new Set([
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'letmein', 'welcome', 'admin', 'administrator', 'iloveyou',
  'monkey', 'dragon', 'sunshine', 'princess', 'football', 'cricket', 'india', 'bharat', 'abc', 'abcd', 'abcdef',
  'asdf', 'zxcvbn', 'secret', 'changeme', 'default', 'login', 'master', 'scamshield', 'user', 'test', 'guest',
])
const SEQUENCES = ['0123456789', '9876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']

export interface PasswordRule { id: string; label: string; ok: boolean }

export function passwordRules(pw: string, ctx: { email?: string; name?: string; phone?: string } = {}): PasswordRule[] {
  const lower = pw.toLowerCase()
  const hasSeq = SEQUENCES.some((seq) => Array.from({ length: seq.length - 4 }, (_, i) => seq.slice(i, i + 5)).some((s) => lower.includes(s)))
  const local = ctx.email?.split('@')[0]?.toLowerCase() ?? ''
  const personal =
    (local.length >= 4 && lower.includes(local)) ||
    (ctx.name ?? '').split(/\s+/).some((p) => p.length >= 4 && lower.includes(p.toLowerCase())) ||
    (!!ctx.phone && !!normalizePhone(ctx.phone) && pw.replace(/\D/g, '').includes(normalizePhone(ctx.phone)!.slice(-10)))
  return [
    { id: 'len', label: 'At least 8 characters', ok: pw.length >= 8 && pw.length <= 64 },
    { id: 'case', label: 'A capital letter and a small letter', ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
    { id: 'digit', label: 'A number (0-9)', ok: /\d/.test(pw) },
    { id: 'special', label: 'A symbol, like ! @ # $', ok: /[^A-Za-z0-9\s]/.test(pw) },
    {
      id: 'guess',
      label: 'Hard to guess (not your name, 12345 or “password”)',
      ok: pw.length > 0 && !/\s/.test(pw) && !/(.)\1{3,}/.test(pw) && !hasSeq &&
        !COMMON.has(lower.replace(/[\d\W_]+$/, '')) && !personal,
    },
  ]
}

export const passwordOk = (pw: string, ctx?: Parameters<typeof passwordRules>[1]) => passwordRules(pw, ctx).every((r) => r.ok)
