import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, api, qs } from './api'
import { prettyPhone, timeAgo, toDate } from './format'
import { getToken, saveSession } from './session'
import {
  asciiDigits, normalizePhone, passwordOk, passwordRules, validateCity, validateEmail, validateName, validatePhone,
} from './validation'

const mobile = fc.stringMatching(/^[6-9][0-9]{9}$/)
const DEVANAGARI = (s: string) => s.replace(/[0-9]/g, (d) => String.fromCodePoint(0x966 + Number(d)))
const BENGALI = (s: string) => s.replace(/[0-9]/g, (d) => String.fromCodePoint(0x9e6 + Number(d)))

describe('phone numbers (random)', () => {
  it('never throws and only returns +91 followed by 10 ASCII digits', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (raw) => {
      const out = normalizePhone(raw)
      expect(out === null || /^\+91[6-9][0-9]{9}$/.test(out)).toBe(true)
    }), { numRuns: 2000 })
  })

  it('is stable: normalising twice gives the same result', () => {
    fc.assert(fc.property(fc.string({ maxLength: 30 }), (raw) => {
      const out = normalizePhone(raw)
      if (out) expect(normalizePhone(out)).toBe(out)
    }), { numRuns: 1000 })
  })

  it('accepts every common way of writing the same number', () => {
    fc.assert(fc.property(mobile, fc.constantFrom('', '+91', '+91 ', '91', '0', '+91-'), fc.constantFrom('', ' ', '-'),
      (d, prefix, sep) => {
        expect(normalizePhone(prefix + d.slice(0, 5) + sep + d.slice(5))).toBe('+91' + d)
      }))
  })

  it('understands digits typed on Hindi and Bengali keyboards (same as the API)', () => {
    fc.assert(fc.property(mobile, (d) => {
      expect(normalizePhone(DEVANAGARI(d))).toBe('+91' + d)
      expect(normalizePhone(BENGALI(d))).toBe('+91' + d)
      expect(asciiDigits(DEVANAGARI(d))).toBe(d)
    }))
  })

  it('prettyPhone only formats valid numbers', () => {
    fc.assert(fc.property(mobile, (d) => { expect(prettyPhone('+91' + d)).toBe(`+91 ${d.slice(0, 5)} ${d.slice(5)}`) }))
    expect(prettyPhone('abc')).toBe('abc')
  })
})

describe('form validation (random)', () => {
  it('validators never throw, and return a message or nothing', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (s) => {
      for (const v of [validateName, validateEmail, validatePhone, validateCity]) {
        const r = v(s)
        expect(r === undefined || (typeof r === 'string' && r.length > 0)).toBe(true)
      }
    }), { numRuns: 1500 })
  })

  it('accepts ordinary names, emails and numbers', () => {
    fc.assert(fc.property(
      fc.stringMatching(/^[A-Z][a-z]{1,10}( [A-Z][a-z]{1,10}){0,2}$/),
      fc.stringMatching(/^[a-z]{3,10}\.[a-z]{2,8}@example\.(com|in)$/),
      mobile,
      (name, email, phone) => {
        expect(validateName(name)).toBeUndefined()
        expect(validateEmail(email)).toBeUndefined()
        expect(validatePhone(phone)).toBeUndefined()
      }))
  })

  it('password checklist never throws and is all-green only for strong passwords', () => {
    fc.assert(fc.property(fc.string({ maxLength: 80 }), (pw) => {
      const rules = passwordRules(pw)
      expect(rules).toHaveLength(5)
      if (passwordOk(pw)) {
        expect(pw.length).toBeGreaterThanOrEqual(8)
        expect(/[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /\s/.test(pw) === false).toBe(true)
      }
    }), { numRuns: 1500 })
  })

  it('rejects passwords containing the user’s own details', () => {
    expect(passwordOk('Zq7!mT#v9Kp')).toBe(true)
    expect(passwordOk('Priya!Strong9', { name: 'Priya Sharma' })).toBe(false)
    expect(passwordOk('Kumar.ravi!77', { email: 'kumar.ravi@example.com' })).toBe(false)
    expect(passwordOk('Ab!9876543210', { phone: '98765 43210' })).toBe(false)
    expect(passwordOk('Password@123')).toBe(false)
  })
})

describe('dates', () => {
  it('reads API timestamps with or without a timezone as UTC', () => {
    fc.assert(fc.property(fc.date({ min: new Date('2020-01-01'), max: new Date('2030-01-01'), noInvalidDate: true }), (d) => {
      const iso = d.toISOString()               // 2026-11-27T11:08:21.000Z
      const bare = iso.replace('Z', '')         // what SQLite sends
      const offset = iso.replace('Z', '+00:00') // what Postgres sends
      expect(toDate(bare).getTime()).toBe(d.getTime())
      expect(toDate(offset).getTime()).toBe(d.getTime())
      expect(typeof timeAgo(iso)).toBe('string')
    }))
  })
})

describe('API client', () => {
  const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers }))

  it('maps 422 errors to fields', async () => {
    respond(422, { detail: 'Validation failed', errors: [{ field: 'email', message: 'Bad email', type: 'x' }, { field: 'request', message: 'Passwords do not match', type: 'x' }] })
    const err = await api.post('/v1/x', {}).catch((e: ApiError) => e) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.fieldMessage('email')).toBe('Bad email')
    expect(err.formMessages).toEqual(['Passwords do not match'])
  })

  it('keeps Retry-After on 429 and gives a friendly message for 5xx', async () => {
    respond(429, { detail: 'Too many failed login attempts. Try again later.' }, { 'Retry-After': '120' })
    const e429 = await api.get('/v1/x').catch((e: ApiError) => e) as ApiError
    expect(e429.retryAfter).toBe(120)
    respond(502, '<html>bad gateway</html>')
    const e502 = await api.get('/v1/x').catch((e: ApiError) => e) as ApiError
    expect(e502.message).toMatch(/something went wrong/i)
  })

  it('treats a network failure as status 0 with a clear message', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await api.get('/v1/x').catch((e: ApiError) => e) as ApiError
    expect(err.status).toBe(0)
    expect(err.message).toMatch(/can’t reach|cannot reach/i)
  })

  it('signs the user out when the session is rejected', async () => {
    saveSession('token-123', 3600)
    expect(getToken()).toBe('token-123')
    respond(401, { detail: 'Invalid or missing credentials' })
    await api.get('/v1/auth/me').catch(() => {})
    expect(getToken()).toBeNull()
  })

  it('never puts empty values in query strings', () => {
    fc.assert(fc.property(fc.dictionary(fc.string({ minLength: 1, maxLength: 8 }), fc.option(fc.string({ maxLength: 8 }), { nil: undefined })), (params) => {
      const s = qs(params)
      const parsed = new URLSearchParams(s.slice(1))
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === '') expect(parsed.has(k)).toBe(false)
        else expect(parsed.get(k)).toBe(v)
      }
    }))
  })
})

describe('session', () => {
  it('expires tokens on time', () => {
    vi.useFakeTimers()
    saveSession('abc', 120)
    expect(getToken()).toBe('abc')
    vi.advanceTimersByTime(120_000)
    expect(getToken()).toBeNull()
    vi.useRealTimers()
  })
})
