import { supabase } from './supabase'

/**
 * AI consent (App Store 5.1.2(i), all platforms). Before the first request
 * that sends a user's data to an AI model we ask once, in <AiConsentSheet/>,
 * and store the answer server-side via set_ai_consent(). Edge functions can
 * also refuse with 403 {code:'ai_consent_required'} (behind a server flag).
 */
export const AI_CONSENT_REQUIRED = 'ai_consent_required'

export class AiConsentDeclinedError extends Error {
  readonly code = AI_CONSENT_REQUIRED
  constructor() {
    super('AI readings need your OK. You can turn them on any time in Settings.')
    this.name = 'AiConsentDeclinedError'
  }
}

let cached: { userId: string; at: string | null } | null = null
type Asker = () => Promise<boolean>
let asker: Asker | null = null
let pending: Promise<boolean> | null = null
const listeners = new Set<(at: string | null) => void>()

/** The sheet registers itself here; one at a time. */
export function registerAiConsentAsker(fn: Asker | null) { asker = fn }

export function onAiConsentChange(fn: (at: string | null) => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.id ?? null
}

export async function getAiConsent(): Promise<string | null> {
  const uid = await currentUserId()
  if (!uid) return null
  if (cached?.userId === uid) return cached.at
  const { data } = await supabase.from('profiles').select('ai_consent_at').eq('id', uid).maybeSingle()
  cached = { userId: uid, at: data?.ai_consent_at ?? null }
  return cached.at
}

export async function setAiConsent(agree: boolean): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_ai_consent', { p_agree: agree })
  if (error) throw error
  const uid = await currentUserId()
  if (uid) cached = { userId: uid, at: data ?? null }
  listeners.forEach(l => l(data ?? null))
  return data ?? null
}

/** Call before any per-user AI request. Resolves when consent exists. */
export async function ensureAiConsent(): Promise<void> {
  if (await getAiConsent()) return
  if (!asker) throw new AiConsentDeclinedError()
  pending ??= asker().finally(() => { pending = null })
  if (!(await pending)) throw new AiConsentDeclinedError()
}

/** For a 403 from an edge function: forget the cached answer and throw. */
export async function throwIfConsentRequired(res: Response): Promise<void> {
  if (res.status !== 403) return
  const body = await res.clone().json().catch(() => null) as { code?: string } | null
  if (body?.code === AI_CONSENT_REQUIRED) {
    cached = null
    throw new AiConsentDeclinedError()
  }
}
