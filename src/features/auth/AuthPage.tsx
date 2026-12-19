import { useState, useEffect, type FormEvent } from 'react'
import { useNavigate, useSearchParams, Navigate, Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useUser } from '@/store/UserContext'
import { Starfield } from '@/components/ui/Starfield'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { trackEvent } from '@/lib/analytics'
import { Capacitor } from '@capacitor/core'
import { signInWithAppleNative } from '@/lib/appleSignIn'
import { Browser } from '@capacitor/browser'
import { NATIVE_AUTH_ERROR } from '@/lib/nativeAuth'

/**
 * ONE email form, no Sign In / Create Account tabs (Hans, 2026-11-27: picking
 * the wrong tab was a dead end). "Continue" signs in; if Supabase rejects the
 * credentials we OFFER to create an account with the same email + password.
 * We never auto-create on a failed sign-in - every mistyped email would become
 * a new account. Supabase won't say whether an email exists (anti-enumeration),
 * so the offer is phrased for both cases: wrong password, or new here.
 * Old `?mode=signin|signup` links still work; the param is simply ignored.
 */
type Mode = 'continue' | 'forgot'

const STORAGE_KEY = 'viastellis_remembered_emails'

interface RememberedEmail {
  email: string
  timestamp: number
}

export function AuthPage() {
  const navigate = useNavigate()
  const [authParams] = useSearchParams()
  const { session, loading: sessionLoading } = useUser()
  const [mode, setMode] = useState<Mode>('continue')
  // Shown after a rejected sign-in: "create my account with this email".
  const [offerCreate, setOfferCreate] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberEmail, setRememberEmail] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(authParams.get('native_error') === '1' ? NATIVE_AUTH_ERROR : '')
  useEffect(() => {
    if (authParams.get('native_error') === '1') setError(NATIVE_AUTH_ERROR)
  }, [authParams])
  const [message, setMessage] = useState('')
  const [rememberedEmails, setRememberedEmails] = useState<RememberedEmail[]>([])

  // Load remembered emails on mount
  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      try {
        const parsed: RememberedEmail[] = JSON.parse(stored)
        // Keep only last 5, sorted by recency
        const recent = parsed.sort((a, b) => b.timestamp - a.timestamp).slice(0, 5)
        setRememberedEmails(recent)
      } catch {
        localStorage.removeItem(STORAGE_KEY)
      }
    }
  }, [])

  function saveEmail(e: string) {
    if (!rememberEmail) return
    const stored = localStorage.getItem(STORAGE_KEY)
    let emails: RememberedEmail[] = stored ? JSON.parse(stored) : []
    // Remove if exists, then add to front
    emails = emails.filter(item => item.email !== e)
    emails.unshift({ email: e, timestamp: Date.now() })
    emails = emails.slice(0, 5) // Keep last 5
    localStorage.setItem(STORAGE_KEY, JSON.stringify(emails))
    setRememberedEmails(emails)
  }

  function forgetEmail(e: string) {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return
    let emails: RememberedEmail[] = JSON.parse(stored)
    emails = emails.filter(item => item.email !== e)
    if (emails.length === 0) {
      localStorage.removeItem(STORAGE_KEY)
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(emails))
    }
    setRememberedEmails(emails)
  }

  async function handleApple() {
    setError('')
    trackEvent('auth_oauth_start', { provider: 'apple' })
    try {
      await signInWithAppleNative()
    } catch (err: unknown) {
      // Closing the sheet is not an error worth showing.
      const msg = err instanceof Error ? err.message : String(err)
      if (/cancel|1001/i.test(msg)) return
      setError(msg || 'Sign in with Apple failed')
    }
  }

  async function handleOAuth(provider: 'google' | 'facebook') {
    setError('')
    trackEvent('auth_oauth_start', { provider })
    try {
      if (Capacitor.isNativePlatform()) {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: 'com.acalistudios.viastellis://auth-callback',
            skipBrowserRedirect: true,
          },
        })
        if (error) throw error
        if (data?.url) {
          await Browser.open({ url: data.url, windowName: '_self' })
        }
      } else {
        await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo: `${window.location.origin}/home` },
        })
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred during authentication')
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setLoading(true)

    try {
      if (mode === 'forgot') {
        const redirectTo = Capacitor.isNativePlatform()
          ? 'com.acalistudios.viastellis://auth-callback'
          : `${window.location.origin}/reset-password`
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo,
        })
        if (error) throw error
        setMessage('Check your email for a password reset link.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) {
          // Wrong password OR no account yet - Supabase deliberately doesn't say
          // which. Offer creation instead of dead-ending on its raw message.
          const code = (error as { code?: string }).code
          if (code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) {
            setOfferCreate(true)
            setError("That email and password don't match an account.")
            return
          }
          throw error
        }
        if (rememberEmail) saveEmail(email)
        // Redirect to /home; AuthGuard will route to /onboarding if no chart exists
        navigate('/home', { replace: true })
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  /** The "I'm new" path, offered after a rejected sign-in. Same email + password. */
  const handleCreate = async () => {
    setError('')
    setMessage('')
    if (password.length < 6) {
      setError('Choose a password of at least 6 characters to create your account.')
      return
    }
    setLoading(true)
    try {
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) throw error

      // Supabase avoids account enumeration by returning a successful-looking
      // response for already-registered emails when email confirmation is on.
      // In that case the returned user has no identities: the account EXISTS,
      // so the sign-in failed on the password. Say so and point at the reset.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setOfferCreate(false)
        setPassword('')
        setError('You already have an account with this email, so the password was wrong. Try again, or reset it below.')
        return
      }

      trackEvent('signup_submit', { method: 'email' })
      if (rememberEmail) saveEmail(email)

      // When email confirmation is disabled in Supabase Auth, signUp returns a
      // live session immediately — skip the "check your email" round-trip (a
      // major signup drop-off point) and take the new user straight into the
      // app. AuthGuard routes them to /onboarding to build their chart.
      if (data.session) {
        navigate('/home', { replace: true })
        return
      }

      setOfferCreate(false)
      setMessage('Check your email to confirm your account, then sign in.')
      setPassword('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  // Already signed in (e.g. just completed an OAuth round-trip that landed here) →
  // send them into the app. AuthGuard then routes to /onboarding if no chart yet.
  if (!sessionLoading && session) {
    return <Navigate to="/home" replace />
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0f0817] via-[#1a1a3f] to-[#0a0e27] flex flex-col items-center justify-center px-6 py-12 relative overflow-hidden">
      <Starfield count={120} />

      {/* Subtle constellation line decoration */}
      <div className="absolute top-20 right-10 w-40 h-40 border border-stardust-400/10 rounded-full" />
      <div className="absolute bottom-32 left-10 w-32 h-32 border border-stardust-400/5 rounded-full" />

      {/* Logo / wordmark — clicking returns to the home page */}
      <Link to="/" className="mb-12 text-center relative z-10 block group" aria-label="ViaStellis home">
        <img
          src="/logo.svg"
          alt="ViaStellis"
          className="w-16 h-16 mx-auto mb-4 drop-shadow-lg group-hover:scale-105 transition-transform"
        />
        <h1 className="font-display text-5xl text-stardust-300 tracking-wide drop-shadow-lg group-hover:text-stardust-200 transition-colors">
          ViaStellis
        </h1>
        <p className="text-slate-300 mt-2 text-sm font-light tracking-widest">
          WISDOM FROM THE STARS
        </p>
      </Link>

      <div className="w-full max-w-sm relative z-10">
        {/* Main auth card */}
        <div className="bg-gradient-to-br from-[#1a1a3f]/80 to-[#0f0817]/80 backdrop-blur-xl border border-stardust-400/20 rounded-3xl p-8 shadow-2xl">
          {/* One entry point for new and returning people - no tabs. */}
          <div className="text-center mb-6">
            <h2 className="text-lg font-semibold text-stardust-200">
              {mode === 'forgot' ? 'Reset your password' : 'Sign in or create your account'}
            </h2>
            {mode !== 'forgot' && (
              <p className="text-xs text-slate-500 mt-1">New or returning, start here. It's free.</p>
            )}
          </div>

          {/* Google sign-in */}
          {mode !== 'forgot' && (
            <>
              {/* Google is the primary path: one tap, no email-confirmation
                  round-trip. Styled as the standout button; email + Facebook are
                  secondary below it. Grouped with its caption so the gap to
                  Facebook is the same whether or not the caption shows. */}
              <div className="flex flex-col gap-3">
              {/* Sign in with Apple: App Store guideline 4.8 requires it on iOS
                  because Google and Facebook are offered. iOS only for now; the
                  Native system sheet + signInWithIdToken (src/lib/appleSignIn.ts). */}
              {Capacitor.getPlatform() === 'ios' && (
                <button
                  type="button"
                  onClick={handleApple}
                  className="w-full flex items-center justify-center gap-3 py-3.5 px-4 rounded-xl bg-black hover:bg-neutral-900 border border-white/20 transition-all text-sm font-semibold text-white"
                >
                  <svg width="16" height="18" viewBox="0 0 16 19" fill="currentColor" aria-hidden="true">
                    <path d="M13.2 10.1c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-4 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.5-1-2.5-3.9zM10.8 3c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4z"/>
                  </svg>
                  Sign in with Apple
                </button>
              )}
              <div>
              <button
                type="button"
                onClick={() => handleOAuth('google')}
                className="w-full flex items-center justify-center gap-3 py-3.5 px-4 rounded-xl bg-white hover:bg-slate-100 transition-all text-sm font-semibold text-slate-800 shadow-lg shadow-black/20"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
                  <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z" fill="#34A853"/>
                  <path d="M3.964 10.71c-.18-.54-.282-1.117-.282-1.71s.102-1.17.282-1.71V4.958H.957C.347 6.173 0 7.548 0 9s.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
                  <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
                </svg>
                Continue with Google
              </button>
              <p className="text-center text-[11px] text-slate-500 mt-1.5">
                Fastest way in — no email confirmation needed
              </p>
              </div>
              <button
                type="button"
                onClick={() => handleOAuth('facebook')}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl border border-stardust-400/20 bg-white/5 hover:bg-white/10 transition-all text-sm font-medium text-slate-300 hover:text-white"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M18 9c0-4.97-4.03-9-9-9S0 4.03 0 9c0 4.49 3.29 8.21 7.59 8.89v-6.29H5.31V9h2.28V7.02c0-2.25 1.34-3.49 3.39-3.49.98 0 2.01.17 2.01.17v2.21h-1.13c-1.11 0-1.46.69-1.46 1.4V9h2.49l-.4 2.6h-2.09v6.29C14.71 17.21 18 13.49 18 9z" fill="#1877F2"/>
                </svg>
                Continue with Facebook
              </button>
              </div>
              <div className="flex items-center gap-3 my-1">
                <div className="flex-1 h-px bg-stardust-400/10" />
                <span className="text-xs text-slate-600">or use email</span>
                <div className="flex-1 h-px bg-stardust-400/10" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            {/* Remembered emails quick-select */}
            {mode === 'continue' && rememberedEmails.length > 0 && (
              <div className="space-y-2 pb-4 border-b border-stardust-400/10">
                <p className="text-xs uppercase tracking-widest text-slate-500 px-1">
                  Recent accounts
                </p>
                <div className="space-y-2">
                  {/* Two sibling buttons inside a div, not a button inside a
                      button: nesting them is invalid HTML and React logs a
                      hydration error for it. Siblings also remove the need for
                      stopPropagation, since the dismiss no longer sits inside
                      the select target. */}
                  {rememberedEmails.map(item => (
                    <div
                      key={item.email}
                      className="w-full flex items-center rounded-lg bg-[#0a0e27]/40 hover:bg-stardust-400/10 border border-stardust-400/10 hover:border-stardust-400/30 transition-all"
                    >
                      <button
                        type="button"
                        onClick={() => setEmail(item.email)}
                        className="flex-1 px-3 py-2 text-left text-sm text-slate-300"
                      >
                        {item.email}
                      </button>
                      <button
                        type="button"
                        onClick={() => forgetEmail(item.email)}
                        aria-label={`Forget ${item.email}`}
                        className="px-3 py-2 text-xs text-slate-500 hover:text-rose-400 transition-colors"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                // The create offer is for the email that was rejected; a new email starts over.
                if (offerCreate) { setOfferCreate(false); setError('') }
              }}
              required
              autoComplete="email"
              className="bg-[#0a0e27]/60 border-stardust-400/20 focus:border-stardust-400/60"
            />

            {mode !== 'forgot' && (
              <Input
                label="Password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                hint={offerCreate ? 'New accounts need at least 6 characters' : undefined}
                autoComplete="current-password"
                className="bg-[#0a0e27]/60 border-stardust-400/20 focus:border-stardust-400/60"
              />
            )}

            {/* Remember email checkbox */}
            {mode !== 'forgot' && (
              <label className="flex items-center gap-2 text-sm text-slate-400 hover:text-slate-300 transition-colors cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-stardust-400/40 bg-[#0a0e27] accent-stardust-400 cursor-pointer"
                />
                <span>Remember this email</span>
              </label>
            )}

            {error && (
              <p className="text-rose-300 text-sm bg-rose-400/10 border border-rose-400/30 rounded-lg px-4 py-3">
                {error}
              </p>
            )}

            {message && (
              <div className="text-emerald-300 text-sm bg-emerald-400/10 border border-emerald-400/30 rounded-lg px-4 py-3">
                <p>{message}</p>
                <p className="text-emerald-200/70 text-xs mt-2 leading-relaxed">
                  Don’t see it? Check your spam or junk folder. To make sure future emails
                  reach your inbox, add <span className="font-medium">Stella@viastellis.com</span> to
                  your contacts.
                </p>

              </div>
            )}

            <Button
              type="submit"
              size="lg"
              isLoading={loading}
              className="mt-2 bg-gradient-to-r from-stardust-400 to-stellar-300 hover:from-stardust-300 hover:to-stellar-200 text-[#0a0e27] shadow-lg shadow-stardust-400/20"
            >
              {mode === 'forgot' ? 'Send Reset Link' : 'Continue'}
            </Button>

            {mode === 'continue' && offerCreate && (
              <div className="rounded-xl border border-stardust-400/30 bg-stardust-400/5 px-4 py-3 text-center">
                <p className="text-sm text-slate-300">New to ViaStellis?</p>
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={loading}
                  className="mt-2 w-full py-2.5 px-4 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-semibold text-stardust-200 transition-colors disabled:opacity-50"
                >
                  Create my account with {email || 'this email'}
                </button>
              </div>
            )}

            {mode === 'continue' && (
              <button
                type="button"
                onClick={() => {
                  setMode('forgot')
                  setOfferCreate(false)
                  setError('')
                  setMessage('')
                }}
                className="text-slate-500 hover:text-stardust-300 text-xs text-center transition-colors py-2"
              >
                Forgot your password?
              </button>
            )}

            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => {
                  setMode('continue')
                  setError('')
                  setMessage('')
                }}
                className="text-slate-500 hover:text-stardust-300 text-xs text-center transition-colors py-2"
              >
                Back to sign in
              </button>
            )}
          </form>
        </div>

        {/* Footer note */}
        <p className="text-center text-xs text-slate-600 mt-8">
          All insights are for entertainment purposes only.
        </p>
      </div>
    </div>
  )
}
