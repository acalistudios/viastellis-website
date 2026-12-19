import { ensureAiConsent, throwIfConsentRequired } from './aiConsent'
/**
 * Client for the deep-dive report Edge Function (one-time personalized reports).
 * Reports are generated once per user from their chart, stored permanently, and
 * re-viewable free forever after purchase. Premium = free.
 */
import { supabase } from './supabase'

const PROXY_BASE = import.meta.env.VITE_SUPABASE_URL
  ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`
  : '/api'

export type ReportKind =
  | 'career' | 'year_ahead' | 'birth_chart' | 'numerology'
  | 'western_birth_chart' | 'western_career' | 'western_year_ahead'

export interface ReportContext {
  name: string
  ascendant: string
  planets: string
  dasha?: string
}

export interface NumerologyContext {
  name: string
  life_path: string
  expression: string
  soul_urge: string
  birthday: string
}

export interface WesternReportContext {
  name: string
  ascendant: string
  midheaven: string
  house_system: string
  planets: string
  aspects: string
}

export interface ReportResult {
  body?: string
  locked?: boolean
  cost?: number
}

export async function getReport(args: {
  kind: ReportKind
  context: ReportContext | NumerologyContext | WesternReportContext
  /** Compact "about the seeker" block from buildPersonaContext (may be ''). */
  persona?: string
  unlock?: boolean
}): Promise<ReportResult> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in.')

  await ensureAiConsent()

  const res = await fetch(`${PROXY_BASE}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(args),
  })

  if (res.status === 402) {
    throw new Error("You're out of credits. Add a credit pack or go Premium to unlock this report.")
  }
  await throwIfConsentRequired(res)
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    throw new Error(e.error ?? 'Could not load this report.')
  }
  return res.json()
}
