import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { ApprovalStatus, PortalRole, UserProfile } from '../lib/supabase'
import {
  listenForAccessRequestStatus,
  loadAccessRequestProfile,
  signInForAccessRequest,
  subscribeToAccessRequestProfile,
  type AccessRequestStatusMessage,
} from '../services/accessRequestService'

interface AccessRequestStatusInput {
  enabled: boolean
  email: string
  password: string
  role: PortalRole
  session: Session | null
  refreshProfile: (sessionOverride?: Session | null) => Promise<UserProfile>
  onApproved: (role: PortalRole) => void
}

export function useAccessRequestStatus({
  enabled,
  email,
  password,
  role,
  session,
  refreshProfile,
  onApproved,
}: AccessRequestStatusInput) {
  const [status, setStatus] = useState<ApprovalStatus>('pending')
  const [rejectionReason, setRejectionReason] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const sessionRef = useRef(session)
  const activeProfileIdRef = useRef<string | null>(null)

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  const applyProfile = useCallback((profile: UserProfile) => {
    if (profile.role !== role) return
    setStatus(profile.approval_status)
    setRejectionReason(profile.rejection_reason)
    if (profile.approval_status === 'approved') {
      onApproved(profile.role)
    }
  }, [onApproved, role])

  const revalidate = useCallback(async (showError = false) => {
    if (!enabled) return
    setChecking(true)
    try {
      let currentSession = sessionRef.current
      if (!currentSession) {
        currentSession = await signInForAccessRequest(email, password)
      }
      if (!currentSession) return
      const profile = await refreshProfile(currentSession)
      applyProfile(profile)
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : ''
      if (showError && !message.includes('Email not confirmed')) {
        setError(message || 'Could not refresh your request status.')
      }
    } finally {
      setChecking(false)
    }
  }, [applyProfile, email, enabled, password, refreshProfile])

  useEffect(() => {
    if (!enabled) return

    const applyMessage = (message: AccessRequestStatusMessage) => {
      if (message.role !== role) return
      setStatus(message.status)
      setRejectionReason(message.rejectionReason)
      void revalidate()
    }
    const stopListening = listenForAccessRequestStatus(applyMessage)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void revalidate()
    }
    const onFocus = () => void revalidate()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)

    const timer = window.setInterval(() => void revalidate(), 10000)
    return () => {
      stopListening()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [enabled, revalidate, role])

  useEffect(() => {
    if (!enabled || !session?.user.id) {
      activeProfileIdRef.current = null
      return
    }
    const userId = session.user.id
    activeProfileIdRef.current = userId
    const stopSubscription = subscribeToAccessRequestProfile(userId, applyProfile)
    void loadAccessRequestProfile(userId)
      .then(applyProfile)
      .catch((profileError: unknown) => {
        setError(
          profileError instanceof Error
            ? profileError.message
            : 'Could not load your request status.',
        )
      })

    return () => {
      if (activeProfileIdRef.current === userId) activeProfileIdRef.current = null
      stopSubscription()
    }
  }, [applyProfile, enabled, session?.user.id])

  return {
    status,
    rejectionReason,
    error,
    checking,
    revalidate: () => revalidate(true),
  }
}
