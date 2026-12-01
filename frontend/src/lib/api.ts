/**
 * Thin fetch wrapper for the ScamShield API.
 * - Adds the Bearer token.
 * - Turns the API's error shapes into one ApiError with per-field messages,
 *   so forms can show each error next to the field it belongs to.
 */
import { clearSession, getToken } from './session'

export interface FieldError { field: string; message: string }

export class ApiError extends Error {
  status: number
  fields: FieldError[]
  retryAfter: number | null

  constructor(status: number, message: string, fields: FieldError[] = [], retryAfter: number | null = null) {
    super(message)
    this.status = status
    this.fields = fields
    this.retryAfter = retryAfter
  }

  /** First message for a field, e.g. err.fieldMessage('email') */
  fieldMessage(name: string): string | undefined {
    return this.fields.find((f) => f.field === name || f.field.startsWith(`${name}.`))?.message
  }

  /** Errors that don't belong to a specific form field (cross-field rules, server messages) */
  get formMessages(): string[] {
    return this.fields.filter((f) => f.field === 'request' || f.field === '').map((f) => f.message)
  }
}

type Body = Record<string, unknown> | URLSearchParams | undefined

async function request<T>(method: string, path: string, body?: Body, opts: { auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = getToken()
  if (token && opts.auth !== false) headers.Authorization = `Bearer ${token}`

  let payload: BodyInit | undefined
  if (body instanceof URLSearchParams) {
    payload = body
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
  } else if (body !== undefined) {
    payload = JSON.stringify(body)
    headers['Content-Type'] = 'application/json'
  }

  let res: Response
  try {
    res = await fetch(path, { method, headers, body: payload })
  } catch {
    throw new ApiError(0, 'Cannot reach the ScamShield server. Check your connection and try again.')
  }

  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (res.ok) return data as T

  // Session expired or revoked: drop it so the app routes back to sign-in
  if (res.status === 401 && token && opts.auth !== false) clearSession()

  const retry = Number(res.headers.get('Retry-After')) || null
  if (res.status === 422 && data && Array.isArray(data.errors)) {
    throw new ApiError(422, 'Please fix the highlighted fields.', data.errors as FieldError[])
  }
  const message = typeof data?.detail === 'string' ? data.detail : defaultMessage(res.status)
  throw new ApiError(res.status, message, [], retry)
}

function defaultMessage(status: number): string {
  if (status === 401) return 'Your session has ended. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return 'Not found.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'Something went wrong on our side. Please try again.'
  return 'Request failed.'
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: Body, opts?: { auth?: boolean }) => request<T>('POST', path, body, opts),
  patch: <T>(path: string, body: Body) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
}

export function qs(params: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}
