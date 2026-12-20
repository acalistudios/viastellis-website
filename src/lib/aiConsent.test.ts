import { beforeEach, expect, test, vi } from 'vitest'

const db = vi.hoisted(() => ({ at: null as string | null, uid: 'u1' as string | null }))
vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: db.uid ? { user: { id: db.uid } } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ai_consent_at: db.at } }) }) }) }),
    rpc: async (_n: string, a: { p_agree: boolean }) => { db.at = a.p_agree ? '2026-12-19T00:00:00Z' : null; return { data: db.at, error: null } },
  },
}))

beforeEach(() => { vi.resetModules(); db.at = null; db.uid = 'u1' })

test('existing consent passes without asking', async () => {
  db.at = '2026-01-01T00:00:00Z'
  const m = await import('./aiConsent')
  const ask = vi.fn()
  m.registerAiConsentAsker(ask)
  await m.ensureAiConsent()
  expect(ask).not.toHaveBeenCalled()
})

test('asks once; Agree resolves, Not now throws the declined error', async () => {
  const m = await import('./aiConsent')
  m.registerAiConsentAsker(async () => false)
  await expect(m.ensureAiConsent()).rejects.toBeInstanceOf(m.AiConsentDeclinedError)
  m.registerAiConsentAsker(async () => { await m.setAiConsent(true); return true })
  await m.ensureAiConsent()
  m.registerAiConsentAsker(async () => { throw new Error('should not ask again') })
  await m.ensureAiConsent()
})

test('a 403 ai_consent_required becomes the declined error; other 403s pass through', async () => {
  const m = await import('./aiConsent')
  const r = (b: unknown) => new Response(JSON.stringify(b), { status: 403 })
  await expect(m.throwIfConsentRequired(r({ code: 'ai_consent_required' }))).rejects.toBeInstanceOf(m.AiConsentDeclinedError)
  await expect(m.throwIfConsentRequired(r({ error: 'banned' }))).resolves.toBeUndefined()
})
