// Mirrors the FastAPI schemas in app/schemas/*.py

export type Role = 'citizen' | 'moderator' | 'admin'
export type EntityType = 'phone' | 'upi' | 'url'
export type Verdict = 'likely_safe' | 'suspicious' | 'high_risk'
export type ReportStatus = 'pending' | 'verified' | 'rejected'
export type ScamType =
  | 'kyc_update' | 'fake_job' | 'lottery_prize' | 'upi_collect' | 'loan_app'
  | 'impersonation' | 'investment' | 'delivery' | 'other'

export interface User {
  id: number
  full_name: string | null
  email: string
  phone: string | null
  state: string | null
  city: string | null
  role: Role
  is_active: boolean
  created_at: string
}

export interface Token { access_token: string; token_type: 'bearer'; expires_in: number }

export interface EntityReputation {
  type: EntityType
  value: string
  known: boolean
  verified_reports: number
  pending_reports: number
  reputation_score: number
  top_scam_type: ScamType | null
  /** Outside scam databases that list it: public phishing feeds, or trusted lists our team imported */
  listings?: Listing[]
  link_check?: LinkCheck | null
}

/** Warning signs in a link itself (GET lookup for links, and each link in a check) */
export interface LinkCheck {
  url: string
  score: number
  signs: { code: string; label: string; params?: Record<string, string | number | boolean> }[]
  expanded_to: string | null
  domain_age_days: number | null
  safe_browsing: boolean | null
  attribution: string | null
}

export interface Listing { source: string; kind: 'feed' | 'trusted'; threat: string | null; reference: string | null; last_seen: string }

export interface SimilarScam { text: string; scam_type: ScamType; similarity: number }

export interface CheckResponse {
  risk_score: number
  verdict: Verdict
  detected_entities: Partial<Record<EntityType, string[]>>
  signals: {
    classifier_probability: number | null
    rule_flags: string[]
    reputation: EntityReputation[]
    similar_scams: SimilarScam[]
    link_checks?: LinkCheck[]
  }
  explanation: { scam_type: ScamType; red_flags: string[]; advice: string; source: 'llm' | 'rules' } | null
  cached: boolean
  latency_ms: number
}

export interface Report {
  id: number
  entity_id: number
  entity: { type: EntityType; value: string }
  scam_type: ScamType
  description: string
  message_text: string | null
  status: ReportStatus
  moderator_note: string | null
  reviewed_at: string | null
  created_at: string
}

/** A measured rate with its 95% confidence range (GET /v1/model/accuracy). */
export interface Rate { value: number | null; hits: number; n: number; ci95: [number, number] }

export interface AccuracyResponse {
  test: {
    test_set: { messages: number; scams: number; safe: number; hard: number }
    training_messages: number
    scams_caught: Rate
    scam_alert_on_scams: Rate
    false_alarms: Rate
    wrongly_red: Rate
    by_difficulty: Record<'normal' | 'hard', { scams_caught: Rate; false_alarms: Rate }>
    scams_caught_by_type: Partial<Record<ScamType, Rate>>
    ranking_auc: { combined: number; classifier_only: number; rules_only: number }
    limits: string[]
  } | null
  live: { answers: number; helpful_pct: number | null; min_answers: number }
}
