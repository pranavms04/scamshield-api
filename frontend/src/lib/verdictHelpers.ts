/** Small, testable helpers behind the result panel (kept out of the component file). */
import type { CheckResponse } from './types'

/** Only a number/UPI/link was checked, and nobody has reported it: "unknown", not "safe". */
export function isUnknownResult(result: CheckResponse): boolean {
  return result.verdict === 'likely_safe' && result.signals.classifier_probability === null
    && !result.signals.reputation.some((r) => r.verified_reports || r.pending_reports || r.listings?.length)
}

/** "What we checked": one plain line so people can see what an answer (or an all-clear) is based on. */
export function checkedSources(result: CheckResponse): string[] {
  const s = result.signals
  const out: string[] = []
  if (s.classifier_probability !== null) out.push('the message wording')
  const reports = s.reputation.reduce((n, r) => n + r.verified_reports + r.pending_reports, 0)
  if (s.reputation.length) out.push(reports ? `reports from people (${reports})` : 'reports from people (none yet)')
  const listings = s.reputation.reduce((n, r) => n + (r.listings?.length ?? 0), 0)
  if (s.reputation.length) out.push(listings ? `scam databases (${listings} match${listings > 1 ? 'es' : ''})` : 'scam databases (no match)')
  if (s.link_checks?.length) out.push('warning signs in the link')
  if (s.link_checks?.some((c) => c.safe_browsing !== null && c.safe_browsing !== undefined)) out.push('Google Safe Browsing')
  return out
}

/**
 * Make links in a warning unclickable ("bit[.]ly/x", "hxxps://"), so a family member can't tap the scam link from the
 * very message that warns them about it. Phone numbers are left alone.
 */
export function defang(text: string): string {
  return text
    .replace(/\bhttp(s?):\/\//gi, 'hxxp$1://')
    // every dot that joins parts of a web address ("sbi.co.in" -> "sbi[.]co[.]in"), even at the end of a sentence
    .replace(/([a-z0-9-])\.(?=[a-z]{2,24}\b)/gi, '$1[.]')
}

/** The WhatsApp/share text for "Warn my family". */
export function warningText(result: CheckResponse, input: { message?: string; phone?: string; upi_id?: string; url?: string },
                            siteUrl: string): string {
  const head = result.verdict === 'high_risk'
    ? '⚠️ SCAM ALERT: ScamShield says this is very likely a scam.'
    : '⚠️ Be careful: ScamShield found warning signs in this.'
  const what = input.message
    ? `"${input.message.replace(/\s+/g, ' ').trim().slice(0, 200)}${input.message.length > 200 ? '…' : ''}"`
    : [input.phone && `Number: ${input.phone}`, input.upi_id && `UPI ID: ${input.upi_id}`, input.url && `Link: ${input.url}`]
      .filter(Boolean).join('\n')
  return [head, '', defang(what), '',
    'Don’t click links, don’t share any OTP or PIN, and don’t pay anything.',
    `Check suspicious messages for free: ${siteUrl}`].join('\n')
}
