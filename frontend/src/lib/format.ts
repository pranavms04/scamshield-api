import type { EntityType, ReportStatus, ScamType, Verdict } from './types'

export const SCAM_TYPE_LABEL: Record<ScamType, string> = {
  kyc_update: 'Fake KYC or bank update',
  fake_job: 'Fake job or task',
  lottery_prize: 'Fake prize or lottery',
  upi_collect: 'UPI PIN or payment trick',
  loan_app: 'Fake loan app',
  impersonation: 'Fake police, bank or officer',
  investment: 'Fake investment or trading',
  delivery: 'Fake parcel or delivery',
  other: 'Something else',
}

export const SCAM_TYPE_HINT: Record<ScamType, string> = {
  kyc_update: '“Your KYC has expired, update now or your account will be blocked.”',
  fake_job: '“Earn ₹5,000 a day liking videos. Pay ₹500 to start.”',
  lottery_prize: '“You won ₹25 lakh in the KBC lucky draw.”',
  upi_collect: '“Enter your UPI PIN to receive your refund.”',
  loan_app: '“Instant loan, no documents.” Later they threaten you.',
  impersonation: 'Someone says they are from the police, CBI, customs or your bank.',
  investment: '“Double your money in 30 days” in a stock or crypto group.',
  delivery: '“Your parcel is held. Pay ₹49 to redeliver.”',
  other: 'It doesn’t match any of the above.',
}

export const ENTITY_LABEL: Record<EntityType, string> = { phone: 'Phone number', upi: 'UPI ID', url: 'Link' }

export const ENTITY_PLACEHOLDER: Record<EntityType, string> = {
  phone: '98765 43210 or +1 912 642 9003',
  upi: 'name@okaxis',
  url: 'bit.ly/abc123',
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  likely_safe: 'Looks safe',
  suspicious: 'Be careful',
  high_risk: 'Scam alert',
}

export const STATUS_LABEL: Record<ReportStatus, string> = {
  pending: 'Being checked',
  verified: 'Confirmed scam',
  rejected: 'Not confirmed',
}

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal',
]

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' })

/** The API stores UTC. Postgres sends an offset; SQLite (dev) doesn't, so treat a bare timestamp as UTC. */
export const toDate = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)

export const formatDate = (iso: string) => dateFmt.format(toDate(iso))
export const formatDateTime = (iso: string) => dateTimeFmt.format(toDate(iso))

export function timeAgo(iso: string): string {
  const diff = (toDate(iso).getTime() - Date.now()) / 1000
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit)
  return 'just now'
}

/** "+919876543210" -> "+91 98765 43210" */
export function prettyPhone(v: string): string {
  const m = v.match(/^\+91(\d{5})(\d{5})$/)
  return m ? `+91 ${m[1]} ${m[2]}` : v
}

export const pct = (x: number) => `${Math.round(x * 100)}`
