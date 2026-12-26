import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  parseUserProfile,
  supabase,
  supabaseConfigurationError,
  type UserProfile,
} from '../lib/supabase'
import { AuthContext } from './context'

export interface AuthContextValue {
  session: Session | null
  profile: UserProfile | null
  loading: boolean
  error: string | null
  refreshProfile: (sessionOverride?: Session | null) => Promise<UserProfile>
  signOut: () => Promise<void>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState<string | null>(supabaseConfigurationError)
  const knownUserIdRef = useRef<string | null | undefined>(undefined)
  const authStateVersionRef = useRef(0)

  const loadProfile = useCallback(async (
    currentSession: Session | null,
    throwOnFailure = false,
    authStateVersion?: number,
  ) => {
    const isCurrentAuthState = () =>
      authStateVersion === undefined || authStateVersion === authStateVersionRef.current
    const fail = (message: string) => {
      if (isCurrentAuthState()) {
        setProfile(null)
        setError(message)
        setLoading(false)
      }
      if (throwOnFailure) throw new Error(message)
      return null
    }
    if (!currentSession) {
      return fail('No active sign-in session was found. Please sign in again.')
    }
    if (!supabase) {
      return fail(supabaseConfigurationError ?? 'Supabase is not configured.')
    }

    const { data, error: queryError } = await supabase
      .from('profiles')
      .select('id, full_name, father_name, email, role, approval_status, unique_code, rejection_reason, avatar_path')
      .eq('id', currentSession.user.id)
      .maybeSingle()

    if (queryError) {
      return fail(`Could not load your account profile: ${queryError.message}`)
    }

    if (!data) {
      return fail(
        'No profile row was found for this account. The Auth-to-profile trigger may not have run when the account was created. Ask an administrator to provision the matching profile in Supabase.',
      )
    }

    try {
      const nextProfile = parseUserProfile(data)
      if (!isCurrentAuthState()) return null
      setProfile(nextProfile)
      setError(null)
      setLoading(false)
      return nextProfile
    } catch (profileError) {
      return fail(
        profileError instanceof Error
          ? profileError.message
          : 'Your profile could not be read.',
      )
    }
  }, [])

  useEffect(() => {
    if (!supabase) {
      return
    }

    let active = true
    let profileLoadTimer: ReturnType<typeof setTimeout> | undefined

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null
      if (knownUserIdRef.current !== undefined && knownUserIdRef.current === nextUserId) {
        return
      }

      knownUserIdRef.current = nextUserId
      const authStateVersion = ++authStateVersionRef.current
      setSession(nextSession)
      if (!nextSession) {
        if (profileLoadTimer) clearTimeout(profileLoadTimer)
        profileLoadTimer = undefined
        setProfile(null)
        setError(null)
        setLoading(false)
        return
      }

      setProfile(null)
      setError(null)
      setLoading(true)
      if (profileLoadTimer) clearTimeout(profileLoadTimer)
      profileLoadTimer = setTimeout(() => {
        if (active) void loadProfile(nextSession, false, authStateVersion)
      }, 0)
    })

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (knownUserIdRef.current !== undefined) return
      if (sessionError) {
        setError(`Could not restore your session: ${sessionError.message}`)
        setLoading(false)
        return
      }

      knownUserIdRef.current = data.session?.user.id ?? null
      const authStateVersion = ++authStateVersionRef.current
      setSession(data.session)
      if (data.session) {
        void loadProfile(data.session, false, authStateVersion)
      } else {
        setLoading(false)
      }
    })

    return () => {
      active = false
      authStateVersionRef.current += 1
      knownUserIdRef.current = undefined
      if (profileLoadTimer) clearTimeout(profileLoadTimer)
      subscription.unsubscribe()
    }
  }, [loadProfile])

  const refreshProfile = useCallback(
    async (sessionOverride?: Session | null) => {
      const currentSession = sessionOverride === undefined ? session : sessionOverride
      const nextUserId = currentSession?.user.id ?? null
      let authStateVersion = authStateVersionRef.current
      if (knownUserIdRef.current !== nextUserId) {
        knownUserIdRef.current = nextUserId
        authStateVersion = ++authStateVersionRef.current
        setSession(currentSession)
        setProfile(null)
        setError(null)
        setLoading(true)
      }
      const nextProfile = await loadProfile(currentSession, true, authStateVersion)
      if (!nextProfile) throw new Error('Your account profile could not be loaded.')
      return nextProfile
    },
    [loadProfile, session],
  )

  const signOut = useCallback(async () => {
    if (!supabase) return
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) throw signOutError
  }, [])

  const value = useMemo(
    () => ({ session, profile, loading, error, refreshProfile, signOut }),
    [session, profile, loading, error, refreshProfile, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
