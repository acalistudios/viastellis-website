import { SignInWithApple } from '@capacitor-community/apple-sign-in'
import { supabase } from './supabase'

/** Random nonce; Apple gets its SHA-256, Supabase gets the raw value to compare. */
function rawNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Native Sign in with Apple (iOS system sheet) -> Supabase id-token sign-in.
 * Apple sends the name and email only on the FIRST authorization, and the
 * email may be a privaterelay.appleid.com address: neither is required here.
 */
export async function signInWithAppleNative(): Promise<void> {
  const nonce = rawNonce()
  const { response } = await SignInWithApple.authorize({
    clientId: 'com.acalistudios.viastellis',
    redirectURI: 'https://viastellis.com',
    scopes: 'email name',
    nonce: await sha256Hex(nonce),
  })
  if (!response.identityToken) throw new Error('Apple did not return an identity token')

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: response.identityToken,
    nonce,
  })
  if (error) throw error

  // First sign-in only: keep the name Apple gives us, or it is lost for good.
  const name = [response.givenName, response.familyName].filter(Boolean).join(' ').trim()
  const userId = data.user?.id
  if (name && userId) {
    await supabase.auth.updateUser({ data: { full_name: name, given_name: response.givenName ?? undefined } })
    const { data: profile } = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle()
    if (!profile?.display_name) {
      await supabase.from('profiles').update({ display_name: name }).eq('id', userId)
    }
  }
}
