/**
 * "Recent checks on this device": the last few checks, kept ONLY in this browser (localStorage), never on our server.
 * Lets people find a result again or re-check it. Cleared on sign-out and with the Clear button, for shared phones.
 */
import { isUnknownResult } from './verdictHelpers'
import type { CheckResponse, Verdict } from './types'

const KEY = 'scamshield.recent'
const MAX = 10

export interface CheckInput { message?: string; phone?: string; upi_id?: string; url?: string }

export interface RecentCheck {
  id: string
  at: number
  input: CheckInput
  summary: string          // what to show in the list
  verdict: Verdict
  unknown: boolean         // "Not reported yet" rather than a real all-clear
}

const listeners = new Set<() => void>()

export function loadRecent(): RecentCheck[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.slice(0, MAX) : []
  } catch {
    return []
  }
}

function save(list: RecentCheck[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)))
  listeners.forEach((l) => l())
}

export function summarize(input: CheckInput): string {
  const text = input.message ?? [input.phone, input.upi_id, input.url].filter(Boolean).join(' · ')
  const one = (text ?? '').replace(/\s+/g, ' ').trim()
  return one.length > 90 ? one.slice(0, 87) + '…' : one
}

const sameInput = (a: CheckInput, b: CheckInput) =>
  (a.message ?? '') === (b.message ?? '') && (a.phone ?? '') === (b.phone ?? '') &&
  (a.upi_id ?? '') === (b.upi_id ?? '') && (a.url ?? '') === (b.url ?? '')

export function addRecent(input: CheckInput, result: CheckResponse) {
  const entry: RecentCheck = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(), input, summary: summarize(input), verdict: result.verdict, unknown: isUnknownResult(result),
  }
  save([entry, ...loadRecent().filter((r) => !sameInput(r.input, input))])
}

export function clearRecent() {
  localStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}

export function onRecentChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Report draft that survives the sign-in detour: a guest taps "Report it", signs in, and lands on a filled form. */
const DRAFT = 'scamshield.reportDraft'
export function saveReportDraft(draft: Record<string, unknown>) { sessionStorage.setItem(DRAFT, JSON.stringify(draft)) }
export function takeReportDraft<T>(): T | null {
  const raw = sessionStorage.getItem(DRAFT)
  if (!raw) return null
  sessionStorage.removeItem(DRAFT)
  try { return JSON.parse(raw) as T } catch { return null }
}
