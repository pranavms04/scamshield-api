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
}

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
