import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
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
  refreshProfile: (sessionOverride?: Session | null) => Promise<UserProfile | null>
  signOut: () => Promise<void>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState<string | null>(supabaseConfigurationError)

  const loadProfile = useCallback(async (currentSession: Session | null) => {
    if (!currentSession || !supabase) {
      setProfile(null)
      setError(supabaseConfigurationError)
      setLoading(false)
      return null
    }

    const { data, error: queryError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, approval_status, unique_code, rejection_reason')
      .eq('id', currentSession.user.id)
      .maybeSingle()

    if (queryError) {
      setProfile(null)
      setError(`Could not load your account profile: ${queryError.message}`)
      setLoading(false)
      return null
    }

    if (!data) {
      setProfile(null)
      setError(
        'Your account profile has not been created yet. Please contact the institute.',
      )
      setLoading(false)
      return null
    }

    try {
      const nextProfile = parseUserProfile(data)
      setProfile(nextProfile)
      setError(null)
      setLoading(false)
      return nextProfile
    } catch (profileError) {
      setProfile(null)
      setError(
        profileError instanceof Error
          ? profileError.message
          : 'Your profile could not be read.',
      )
      setLoading(false)
      return null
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
      setSession(nextSession)
      if (!nextSession) {
        setProfile(null)
        setError(null)
        setLoading(false)
        return
      }

      setLoading(true)
      if (profileLoadTimer) clearTimeout(profileLoadTimer)
      profileLoadTimer = setTimeout(() => {
        if (active) void loadProfile(nextSession)
      }, 0)
    })

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) {
        setError(`Could not restore your session: ${sessionError.message}`)
        setLoading(false)
        return
      }

      setSession(data.session)
      if (data.session) {
        void loadProfile(data.session)
      } else {
        setLoading(false)
      }
    })

    return () => {
      active = false
      if (profileLoadTimer) clearTimeout(profileLoadTimer)
      subscription.unsubscribe()
    }
  }, [loadProfile])

  const refreshProfile = useCallback(
    async (sessionOverride?: Session | null) =>
      loadProfile(sessionOverride === undefined ? session : sessionOverride),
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
