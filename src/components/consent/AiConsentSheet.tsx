import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { registerAiConsentAsker, setAiConsent } from '@/lib/aiConsent'

/**
 * Asks once, at first AI use (not at sign-up), before birth details or typed
 * text go to an AI model. Mounted once in App; lib/aiConsent opens it.
 */
export default function AiConsentSheet() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const resolveRef = useRef<((ok: boolean) => void) | null>(null)

  useEffect(() => {
    registerAiConsentAsker(() => new Promise<boolean>(resolve => {
      resolveRef.current = resolve
      setError('')
      setOpen(true)
    }))
    return () => registerAiConsentAsker(null)
  }, [])

  function finish(ok: boolean) {
    setOpen(false)
    resolveRef.current?.(ok)
    resolveRef.current = null
  }

  async function agree() {
    setBusy(true)
    setError('')
    try {
      await setAiConsent(true)
      finish(true)
    } catch {
      setError('Could not save your choice. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="ai-consent-title">
      <div className="w-full max-w-md rounded-2xl border border-stardust-400/20 bg-cosmos-950 p-6 shadow-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h2 id="ai-consent-title" className="font-display text-2xl text-stardust-300 mb-3">Before Stella writes for you</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          To write your readings, ViaStellis sends your birth details and what you type to
          {' '}<strong>Google Gemini</strong>, with <strong>Anthropic Claude</strong> as a backup.
          They process it only to answer you and don't use it to train their models.
        </p>
        <p className="text-sm text-slate-400 mt-3">
          Your chart, calculations and daily sign horoscopes work without this.{' '}
          <Link to="/privacy" className="text-stardust-400 underline" onClick={() => finish(false)}>Privacy policy</Link>
        </p>
        {error && <p className="text-sm text-red-400 mt-3">{error}</p>}
        <div className="flex gap-3 mt-6">
          <button type="button" onClick={() => finish(false)} disabled={busy}
            className="flex-1 py-3 rounded-xl border border-stardust-400/20 text-sm text-slate-300 hover:bg-white/5">
            Not now
          </button>
          <button type="button" onClick={agree} disabled={busy}
            className="flex-1 py-3 rounded-xl bg-stardust-400 text-sm font-semibold text-cosmos-950 hover:bg-stardust-300 disabled:opacity-60">
            {busy ? 'Saving…' : 'Agree'}
          </button>
        </div>
      </div>
    </div>
  )
}
